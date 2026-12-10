"""Install the simulator-only standalone keyboard control."""
import plistlib
import subprocess

def install(root, work, device, cache):
    name = "KeyboardControl"
    app = work/(name + ".app")
    app.mkdir()
    info = dict(CFBundleIdentifier="org.agentpolyfill.keyboard-control",CFBundleExecutable=name,CFBundleName=name,
                CFBundlePackageType="APPL",CFBundleVersion="1",CFBundleShortVersionString="1",MinimumOSVersion="17.0",
                UIDeviceFamily=[1,2],CFBundleSupportedPlatforms=["iPhoneSimulator"],UILaunchScreen={},
                NSAppTransportSecurity={"NSAllowsLocalNetworking":True})
    (app/"Info.plist").write_bytes(plistlib.dumps(info))
    sdk = subprocess.check_output(["xcrun","--sdk","iphonesimulator","--show-sdk-path"],text=True).strip()
    subprocess.run(["xcrun","--sdk","iphonesimulator","swiftc","-parse-as-library","-target","arm64-apple-ios17.0-simulator","-sdk",sdk,
                    *(["-module-cache-path",str(cache)] if cache else []),str(root/"test/StandaloneKeyboard.swift"),
                    str(root/"ios/CanvasKeyboard.swift"),"-o",str(app/name)],check=True)
    subprocess.run(["codesign","--force","--sign","-",str(app)],check=True)
    subprocess.run(["xcrun","simctl","install",device,str(app)],check=True)
