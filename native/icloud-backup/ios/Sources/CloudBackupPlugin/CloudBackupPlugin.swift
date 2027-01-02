import Foundation
import UIKit
import Capacitor

// Reads and writes files in the app's own iCloud Drive folder. What to keep, and
// when to write, is decided in backup.js.
@objc(CloudBackupPlugin)
public class CloudBackupPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CloudBackupPlugin"
    public let jsName = "CloudBackup"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "write", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "list", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise)
    ]

    private let queue = DispatchQueue(label: "com.tomgarrett.foundry.icloud", qos: .userInitiated)
    private var searches: [UUID: CloudSearch] = [:]   // used on the main thread only

    // Nil when iCloud Drive is off, signed out, or not allowed for this build.
    // Apple asks for this call to stay off the main thread.
    private func folder() -> URL? {
        guard let root = FileManager.default.url(forUbiquityContainerIdentifier: nil) else { return nil }
        let documents = root.appendingPathComponent("Documents", isDirectory: true)
        try? FileManager.default.createDirectory(at: documents, withIntermediateDirectories: true)
        return documents
    }

    private func file(_ call: CAPPluginCall) -> URL? {
        guard let name = call.getString("name"), name.hasSuffix(".json"), !name.contains("/") else {
            call.reject("A .json file name is needed")
            return nil
        }
        guard let folder = folder() else {
            call.reject("iCloud Drive is not available", "UNAVAILABLE")
            return nil
        }
        return folder.appendingPathComponent(name, isDirectory: false)
    }

    @objc func write(_ call: CAPPluginCall) {
        // Foundry often writes as it goes to the background, so ask iOS for time to finish.
        var task = UIBackgroundTaskIdentifier.invalid
        task = UIApplication.shared.beginBackgroundTask(withName: "iCloud backup") {
            UIApplication.shared.endBackgroundTask(task)
            task = .invalid
        }
        queue.async {
            defer {
                DispatchQueue.main.async {
                    if task != .invalid { UIApplication.shared.endBackgroundTask(task) }
                    task = .invalid
                }
            }
            guard let data = call.getString("data")?.data(using: .utf8) else {
                call.reject("Nothing to write")
                return
            }
            guard let url = self.file(call) else { return }
            var coordination: NSError?
            var failure: Error?
            NSFileCoordinator().coordinate(writingItemAt: url, options: .forReplacing, error: &coordination) { target in
                do { try data.write(to: target, options: .atomic) } catch { failure = error }
            }
            if let error = failure ?? coordination {
                call.reject(error.localizedDescription, "FAILED", error)
            } else {
                call.resolve()
            }
        }
    }

    // A new phone holds no copies yet, so this asks iCloud and not the local folder.
    @objc func list(_ call: CAPPluginCall) {
        queue.async {
            guard self.folder() != nil else {
                call.reject("iCloud Drive is not available", "UNAVAILABLE")
                return
            }
            DispatchQueue.main.async {
                let id = UUID()
                let search = CloudSearch { files in
                    self.searches[id] = nil
                    if let files = files {
                        call.resolve(["files": files])
                    } else {
                        call.reject("iCloud did not answer", "FAILED")
                    }
                }
                self.searches[id] = search
                search.start()
            }
        }
    }

    @objc func read(_ call: CAPPluginCall) {
        // Its own queue: a slow download must not hold up the next backup.
        DispatchQueue.global(qos: .userInitiated).async {
            guard let url = self.file(call) else { return }
            try? FileManager.default.startDownloadingUbiquitousItem(at: url)
            var coordination: NSError?
            var failure: Error?
            var text: String?
            NSFileCoordinator().coordinate(readingItemAt: url, options: [], error: &coordination) { target in
                do { text = try String(contentsOf: target, encoding: .utf8) } catch { failure = error }
            }
            if let text = text {
                call.resolve(["data": text])
            } else {
                call.reject((failure ?? coordination)?.localizedDescription ?? "Could not read the file", "FAILED")
            }
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        queue.async {
            guard let url = self.file(call) else { return }
            var coordination: NSError?
            var failure: Error?
            NSFileCoordinator().coordinate(writingItemAt: url, options: .forDeleting, error: &coordination) { target in
                do { try FileManager.default.removeItem(at: target) } catch { failure = error }
            }
            if let error = failure ?? coordination {
                call.reject(error.localizedDescription, "FAILED", error)
            } else {
                call.resolve()
            }
        }
    }
}

// One search of the iCloud Drive folder. Start it on the main thread. Calls back
// once, with nil if iCloud takes longer than 15 seconds.
private final class CloudSearch {
    private let query = NSMetadataQuery()
    private var observer: NSObjectProtocol?
    private var done: (([JSObject]?) -> Void)?

    init(done: @escaping ([JSObject]?) -> Void) {
        self.done = done
    }

    func start() {
        query.searchScopes = [NSMetadataQueryUbiquitousDocumentsScope]
        query.predicate = NSPredicate(format: "%K LIKE '*.json'", NSMetadataItemFSNameKey)
        observer = NotificationCenter.default.addObserver(
            forName: .NSMetadataQueryDidFinishGathering, object: query, queue: .main
        ) { [weak self] _ in
            self?.finish(found: true)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self] in
            self?.finish(found: false)
        }
        if !query.start() { finish(found: false) }
    }

    private func finish(found: Bool) {
        guard let done = done else { return }
        self.done = nil
        query.disableUpdates()
        let files: [JSObject] = query.results.compactMap { result in
            guard let item = result as? NSMetadataItem,
                  let name = item.value(forAttribute: NSMetadataItemFSNameKey) as? String else { return nil }
            let changed = item.value(forAttribute: NSMetadataItemFSContentChangeDateKey) as? Date
            let uploaded = item.value(forAttribute: NSMetadataUbiquitousItemIsUploadedKey) as? Bool
            return [
                "name": name,
                "modified": (changed?.timeIntervalSince1970 ?? 0) * 1000,
                "uploaded": uploaded ?? false
            ]
        }
        query.stop()
        if let observer = observer { NotificationCenter.default.removeObserver(observer) }
        done(found ? files : nil)
    }
}
