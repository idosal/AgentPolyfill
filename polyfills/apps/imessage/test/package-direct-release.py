"""Package the direct Messages candidate from an allowlist. Run after npm run build."""
import argparse
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument("output",type=Path)
args=parser.parse_args()
host=Path(__file__).resolve().parents[1]
repository=host.parents[2]
prefix="agentpolyfill-messages/"
members={}
def include(path):
    if path.is_symlink() or not path.is_file(): raise ValueError(path)
    members[prefix+path.relative_to(repository).as_posix()]=path
for pattern in ["*.mjs","package*.json","web/*.mjs","web/*.html","hermes/*.py","hermes/plugin.yaml",
                "ios/*.swift","ios/*.plist","ios/*.xcprivacy","ios/THIRD_PARTY_LICENSES.txt","ios/Tests/*.swift",
                "ios/MCPApps.xcodeproj/project.pbxproj","ios/MCPApps.xcodeproj/xcshareddata/xcschemes/*.xcscheme",
                "ios/*.xcassets/ExampleBudget.dataset/budget.json","ios/*.xcassets/MessagesPrivacy.dataset/policy.txt","example/NOTICES.txt","ios/*.xcassets/**/Contents.json","ios/*.xcassets/**/*.png","ios/*.xcassets/DirectRenderer.dataset/renderer.bin",
                "model/*.cfg","model/*.tla","test/*.test.mjs"]:
    for path in host.glob(pattern): include(path)
fixtures="""agent-fixture.mjs capture-bubble.mjs deferred-thumbnail.mjs review-browser.mjs set-approved-context.mjs
preview-pixel.jpg direct-native-producer.py direct-native-receiver.py claude-channel.mjs hermes-channel.py channel_fixture.py
archive-for-store.py receiver.py recording.py ReceiverFixture.swift DirectMailboxFixture.swift DirectNativeReceiver.swift inspect-release.py export-receiver-video.py"""
for name in fixtures.split(): include(host/"test"/name)
for name in ["policy.mjs","sandbox.mjs","native.mjs"]: include(host.parent/"pi"/name)
for path in [repository/"LICENSE",repository/"tools/hermes/fake_model.py",host/"test/observe-server.mjs"]: include(path)
guide=(host/"DIRECT-RELEASE.md").read_text()
adapter=(host/"README.md").read_text().split("### Hermes with BlueBubbles\n",1)[1].split("### Reproduce the agent and compliance tests",1)[0]
adapter=("### Hermes with BlueBubbles\n"+adapter).split("In default mode the wrapper posts",1)[0].rstrip()
base=prefix+"polyfills/apps/imessage/"
with ZipFile(args.output,"x",compression=ZIP_DEFLATED) as archive:
    for name,path in sorted(members.items()): archive.write(path,name)
    archive.writestr(prefix+"README.md","# AgentPolyfill for Messages\n\n[Build, configure and verify the direct Messages host](polyfills/apps/imessage/README.md).\n")
    archive.writestr(base+"README.md",guide)
    archive.writestr(base+"AGENT-SETUP.md",adapter+"\n")
