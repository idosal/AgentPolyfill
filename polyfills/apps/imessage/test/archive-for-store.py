"""Check the local Apple upload toolchain and optionally create a signed archive. Never uploads."""
import argparse
import re
import subprocess
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--team", required=True, help="The ten-character Apple developer team ID")
parser.add_argument("--bundle", required=True, help="Registered containing app bundle ID")
parser.add_argument("--archive", type=Path, help="New .xcarchive path; omit for a read-only preflight")
args = parser.parse_args()
if not re.fullmatch(r"[A-Z0-9]{10}", args.team):
    parser.error("Enter the registered ten-character Team ID.")
if not re.fullmatch(r"[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+){2,}", args.bundle):
    parser.error("Enter the registered containing app bundle identifier.")
if args.archive and (args.archive.suffix != ".xcarchive" or args.archive.exists()):
    parser.error("Choose a new .xcarchive path.")
version = subprocess.check_output(["xcodebuild", "-version"], text=True)
sdk = subprocess.check_output(["xcrun", "--sdk", "iphoneos", "--show-sdk-version"], text=True).strip()
if int(version.split()[1].split(".")[0]) < 26 or int(sdk.split(".")[0]) < 26:
    raise SystemExit(f"Apple upload requires Xcode 26+ and iOS SDK 26+. Found {version.splitlines()[0]}, SDK {sdk}.")
root = Path(__file__).resolve().parents[1]
print(f"Toolchain ready. Register {args.bundle} and {args.bundle}.MessagesExtension with team {args.team}.", flush=True)
if args.archive:
    subprocess.run(["npm", "run", "build"], cwd=root, check=True)
    subprocess.run(["xcodebuild", "archive", "-project", str(root/"ios/MCPApps.xcodeproj"),
                    "-scheme", "MCPApps", "-configuration", "Release", "-destination", "generic/platform=iOS",
                    "-archivePath", str(args.archive.resolve()), "CODE_SIGN_STYLE=Automatic",
                    f"DEVELOPMENT_TEAM={args.team}", f"MCP_APP_BUNDLE_ID={args.bundle}"], check=True)
    subprocess.run(["python3", str(root/"test/inspect-release.py"), str(args.archive)], check=True)
    print("Validate the archive in Xcode Organizer.")
