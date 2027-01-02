"""Turns on iCloud backup in the generated iOS project, if the profile allows it.

Usage: setup-icloud.py <decoded profile plist> <ios/App folder>
Prints "on" or "off". Changes nothing when the profile has no iCloud container,
so a build made before the Apple set-up still works, without the backup.
"""
import plistlib, sys
from pathlib import Path

CONTAINER = 'iCloud.com.tomgarrett.foundry'
profile, ios = Path(sys.argv[1]), Path(sys.argv[2])
allowed = plistlib.loads(profile.read_bytes()).get('Entitlements', {})
if CONTAINER not in allowed.get('com.apple.developer.ubiquity-container-identifiers', []):
    print('off')
    sys.exit()

(ios / 'App/App.entitlements').write_bytes(plistlib.dumps({
    'com.apple.developer.icloud-container-identifiers': [CONTAINER],
    'com.apple.developer.icloud-services': ['CloudDocuments'],
    'com.apple.developer.ubiquity-container-identifiers': [CONTAINER],
}))

# Shows a Foundry folder in the Files app.
info = ios / 'App/Info.plist'
data = plistlib.loads(info.read_bytes())
data['NSUbiquitousContainers'] = {CONTAINER: {
    'NSUbiquitousContainerIsDocumentScopePublic': True,
    'NSUbiquitousContainerName': 'Foundry',
    'NSUbiquitousContainerSupportedFolderLevels': 'None',
}}
info.write_bytes(plistlib.dumps(data, sort_keys=False))

# The app only shows the backup when this is set.
with open(ios / 'App/public/build-info.js', 'a') as f:
    f.write('const CLOUD_BUILD = true;\n')
print('on')
