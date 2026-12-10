"""Inspect the built app and extension before device testing or distribution."""
import argparse
import plistlib
import re
import subprocess
from pathlib import Path

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument("archive",type=Path)
parser.add_argument("--for-distribution",action="store_true",help="also require upload SDK and Apple Distribution signatures")
args=parser.parse_args()
def require(condition,message):
    if not condition: raise SystemExit(message)
def read(path):
    return plistlib.loads(path.read_bytes())
apps=list((args.archive/"Products/Applications").glob("*.app"))
require(len(apps)==1,"Expected one archived app.")
app=apps[0]
plugins=list((app/"PlugIns").glob("*.appex"))
require(len(plugins)==1,"Expected one embedded extension.")
extension=plugins[0]
main,plug=(read(path/"Info.plist") for path in (app,extension))
require(plug["NSExtension"]["NSExtensionPointIdentifier"]=="com.apple.message-payload-provider","Wrong extension type.")
require(plug["CFBundleIdentifier"].startswith(main["CFBundleIdentifier"]+"."),"Unrelated bundle identifiers.")
for key in ("CFBundleVersion","CFBundleShortVersionString"):
    require(main[key]==plug[key],"App and extension versions differ.")
manifest=read(extension/"PrivacyInfo.xcprivacy")
require(any(entry["NSPrivacyAccessedAPIType"]=="NSPrivacyAccessedAPICategorySystemBootTime" and
            "35F9.1" in entry["NSPrivacyAccessedAPITypeReasons"] for entry in manifest["NSPrivacyAccessedAPITypes"]),
        "Missing elapsed-time declaration.")
require((extension/"Assets.car").is_file(),"Missing compiled assets.")
licenses=(extension/"THIRD_PARTY_LICENSES.txt").read_text()
require(all(name in licenses for name in ("@modelcontextprotocol/ext-apps","@modelcontextprotocol/sdk","zod")),"Incomplete renderer notices.")
for path,meta in ((app,main),(extension,plug)):
    require(meta.get("DTPlatformName")=="iphoneos","Expected an iPhone device archive.")
    require((path/meta["CFBundleExecutable"]).is_file(),"Missing native executable.")
    if args.for_distribution:
        sdk=re.fullmatch(r"iphoneos(\d+)\.\d+(?:\.\d+)?",meta.get("DTSDKName",""))
        require(sdk and int(sdk[1])>=26 and int(meta.get("DTXcode","0"))>=2600,"TestFlight requires Xcode 26 and iOS SDK 26 or later.")
        subprocess.run(["codesign","--verify","--strict",str(path)],check=True)
        signing=subprocess.check_output(["codesign","-dv","--verbose=4",str(path)],stderr=subprocess.STDOUT,text=True)
        require("Authority=Apple Distribution:" in signing or "Authority=iPhone Distribution:" in signing,
                "Expected Apple Distribution signing.")
print("Verified embedded Messages extension, device build, version, assets, notices and privacy manifest.")
