"""Decode the unique result in both the received bubble and the opened app."""
import sys
from PIL import Image
import zxingcpp

expected, *screenshots = sys.argv[1:]
assert len(screenshots) == 2
for phase, path in zip(("incoming bubble", "original WebView"), screenshots):
    with Image.open(path) as image:
        codes = zxingcpp.read_barcodes(image, formats=zxingcpp.BarcodeFormat.QRCode)
    assert any(code.valid and code.text == expected for code in codes), "QR result missing in " + phase
    print("PASS decoded this run's original QR payload in the " + phase + ".", flush=True)
