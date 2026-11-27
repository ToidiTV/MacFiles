"""Package the repository's Folders.app as a compressed drag-to-install disk image."""
import argparse
import os
import pathlib
import plistlib
import subprocess
import tempfile

try:
    from dmgbuild import build_dmg
except ImportError:
    raise SystemExit("Install dmgbuild==1.6.5 into your packaging Python environment.")

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--replace", action="store_true", help="Replace the existing local DMG after verification")
parser.add_argument("--rc", type=int, help="Number the candidate DMG while preserving the app version")
parser.add_argument("--sign", metavar="IDENTITY", help="Developer ID Application identity for distribution signing")
args = parser.parse_args()
if args.rc is not None and (args.rc < 1 or not args.sign):
    parser.error("An RC requires a positive number and a Developer ID signing identity")

app = pathlib.Path(__file__).resolve().parents[3] / "Folders.app"
with (app / "Contents/Info.plist").open("rb") as plist:
    version = plistlib.load(plist)["CFBundleShortVersionString"]
downloads = pathlib.Path.home() / "Downloads"
suffix = f"-rc{args.rc}" if args.rc else ""
destination = downloads / f"Folders-{version}{suffix}.dmg"
if destination.exists() and not args.replace:
    raise SystemExit(f"Already exists: {destination}")
with tempfile.TemporaryDirectory(dir=downloads) as directory:
    temp = pathlib.Path(directory)
    image = temp / destination.name
    if args.sign:
        staged = temp / app.name
        subprocess.run(["ditto", "--noextattr", app, staged], check=True)
        app = staged
        sign = ["codesign", "--force", "--timestamp", "--sign", args.sign]
        for helper in ["7zz", "macfiles-askpass", "macfiles-git-credential", "macfiles-icon-helper"]:
            subprocess.run(sign + ["--options", "runtime", app / "Contents/Resources/Tools" / helper], check=True)
        subprocess.run(sign + ["--options", "runtime", app], check=True)
        subprocess.run(["codesign", "--verify", "--deep", "--strict", "-R", "=anchor apple generic and certificate leaf[field.1.2.840.113635.100.6.1.13] exists", app], check=True)
    build_dmg(str(image), "Folders", settings={
        "format": "UDZO",
        "files": [str(app)],
        "symlinks": {"Applications": "/Applications"},
        "background": str(pathlib.Path(__file__).resolve().with_name("installer.png")),
        "window_rect": ((160, 120), (620, 358)),
        "icon_locations": {app.name: (158, 206), "Applications": (462, 206)},
        "icon_size": 112,
        "text_size": 15,
    })
    if args.sign:
        subprocess.run(sign + [image], check=True)
        subprocess.run(["codesign", "--verify", "--strict", image], check=True)
    subprocess.run(["hdiutil", "verify", image], check=True)
    if args.replace:
        os.replace(image, destination)
    else:
        os.link(image, destination)
print(destination)
