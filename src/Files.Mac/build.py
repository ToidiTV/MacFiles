#!/usr/bin/env python3
"""Build and package the native MacFiles application with the bundled archive backend."""
import argparse
import pathlib
import plistlib
import platform
import shutil
import subprocess

ROOT = pathlib.Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument("--output", type=pathlib.Path, default=ROOT.parents[1])
parser.add_argument("--configuration", choices=["debug", "release"], default="release")
parser.add_argument("--skip-build", action="store_true")
parser.add_argument("--bundle-id", default="com.toidi.macfiles", help="Use a separate preference domain for UI test builds")
parser.add_argument("--universal", action="store_true", help="Build both Apple Silicon and Intel architectures")
args = parser.parse_args()
# Secondary worktrees should compile/test without producing duplicate app bundles.
try:
    worktrees = subprocess.check_output(["git", "worktree", "list", "--porcelain"], cwd=ROOT, text=True)
    primary = pathlib.Path(worktrees.splitlines()[0].removeprefix("worktree "))
    if ROOT.parents[1] != primary and args.output.resolve() == ROOT.parents[1]:
        parser.error("Use swift build/test in feature worktrees. Package from the primary checkout after merging.")
except (subprocess.CalledProcessError, FileNotFoundError, IndexError):
    pass
architectures = ["--arch", "arm64", "--arch", "x86_64"] if args.universal else []
clang_architectures = ["-arch", "arm64", "-arch", "x86_64"] if args.universal else []
subprocess.run(["xcrun", "clang"] + clang_architectures + ["-O2", "-mmacosx-version-min=14.0", str(ROOT / "Tools/macfiles-askpass.c"), "-o", str(ROOT / "Tools/macfiles-askpass")], check=True)
subprocess.run(["xcrun", "clang"] + clang_architectures + ["-O2", "-mmacosx-version-min=14.0", "-framework", "Security", "-framework", "CoreFoundation", str(ROOT / "Tools/macfiles-git-credential.c"), "-o", str(ROOT / "Tools/macfiles-git-credential")], check=True)
helper = ROOT / "Tools/macfiles-icon-helper"
if args.universal:
    helper_parts = []
    for arch in ["arm64", "x86_64"]:
        part = ROOT / "work" / ("icon-helper-" + arch)
        part.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["xcrun", "swiftc", "-target", arch + "-apple-macos14.0", str(ROOT / "Tools/macfiles-icon-helper.swift"), "-o", str(part)], check=True)
        helper_parts.append(str(part))
    subprocess.run(["xcrun", "lipo", "-create"] + helper_parts + ["-output", str(helper)], check=True)
else:
    subprocess.run(["xcrun", "swiftc", "-target", platform.machine() + "-apple-macos14.0", str(ROOT / "Tools/macfiles-icon-helper.swift"), "-o", str(helper)], check=True)
if not args.skip_build:
    subprocess.run(["swift", "build", "-c", args.configuration] + architectures, cwd=ROOT, check=True)
binary_dir = pathlib.Path(subprocess.check_output(
    ["swift", "build", "-c", args.configuration, "--show-bin-path"] + architectures, cwd=ROOT, text=True).strip())
app = args.output.resolve() / "MacFiles.app"
selected_icon = "Default"
if app.exists():
    try:
        with (app / "Contents/Info.plist").open("rb") as previous:
            prior = plistlib.load(previous)
        choice = prior.get("MacFilesIconChoice", "Default")
        if prior.get("CFBundleIdentifier") == args.bundle_id and choice in ["Default", "Dark", "ClearLight", "ClearDark", "TintedLight", "TintedDark"]:
            selected_icon = choice
    except (OSError, ValueError, plistlib.InvalidFileException):
        pass
    shutil.rmtree(app)
macos = app / "Contents" / "MacOS"
resources = app / "Contents" / "Resources"
macos.mkdir(parents=True)
resources.mkdir(parents=True)
shutil.copy2(binary_dir / "MacFiles", macos / "MacFiles")
for bundle in binary_dir.glob("MacFiles_*.bundle"):
    if bundle.name.endswith("Tests.bundle"): continue
    shutil.copytree(bundle, resources / bundle.name)
for license_name in ["LICENSE-MIT", "LICENSE-MPL", "LICENSE-libarchive", "LICENSE-7zip", "LICENSE-LGPL-2.1", "LICENSE-ufbx"]:
    shutil.copy2(ROOT / "Notices" / license_name, resources / license_name)
shutil.copytree(ROOT / "Tools", resources / "Tools")
shutil.copy2(ROOT / "PORTING.md", resources / "PORTING.md")
shutil.copy2(ROOT / "PARITY-AUDIT.md", resources / "PARITY-AUDIT.md")
iconset = ROOT / "work" / "MacFiles.iconset"
iconset.mkdir(parents=True, exist_ok=True)
icon_source = ROOT / "Packaging" / "MacFiles.png"
for size in [16, 32, 128, 256, 512]:
    for scale in [1, 2]:
        target = iconset / f"icon_{size}x{size}{'@2x' if scale == 2 else ''}.png"
        subprocess.run(["sips", "-z", str(size * scale), str(size * scale), str(icon_source), "--out", str(target)],
                       check=True, stdout=subprocess.DEVNULL)
subprocess.run(["iconutil", "-c", "icns", str(iconset), "-o", str(resources / "MacFiles-Signature-19.icns")], check=True)
icon_choices = resources
for choice in ["Default", "Dark", "ClearLight", "ClearDark", "TintedLight", "TintedDark"]:
    source = ROOT / "Packaging" / "IconComposerExports" / ("Icon-iOS-" + choice + "-1024@1x.png")
    for size in [16, 32, 128, 256, 512]:
        for scale in [1, 2]:
            target = iconset / f"icon_{size}x{size}{'@2x' if scale == 2 else ''}.png"
            subprocess.run(["sips", "-z", str(size * scale), str(size * scale), str(source), "--out", str(target)], check=True, stdout=subprocess.DEVNULL)
    subprocess.run(["iconutil", "-c", "icns", str(iconset), "-o", str(icon_choices / ("MacFiles-" + choice + ".icns"))], check=True)
for localization in (ROOT / "Sources" / "FilesApp" / "Resources").glob("*.lproj"):
    shutil.copytree(localization, resources / localization.name)
info = {
    "CFBundleName": "MacFiles", "CFBundleDisplayName": "MacFiles", "CFBundleExecutable": "MacFiles",
    "CFBundleIdentifier": args.bundle_id, "CFBundlePackageType": "APPL",
    "CFBundleShortVersionString": "0.8.17", "CFBundleVersion": "32", "CFBundleIconFile": "MacFiles-" + selected_icon + ".icns",
    "MacFilesIconChoice": selected_icon,
    "CFBundleDevelopmentRegion": "en",
    "LSMinimumSystemVersion": "14.0", "NSHighResolutionCapable": True,
    "NSPrincipalClass": "NSApplication", "NSSupportsAutomaticTermination": False,
    "NSAppleEventsUsageDescription": "MacFiles opens Finder’s Get Info window for the files you select.",
    "NSHumanReadableCopyright": "Based on Files Community. See bundled MIT and MPL-2.0 notices.",
    "NSDesktopFolderUsageDescription": "MacFiles browses and manages the files you choose on your Desktop.",
    "NSDocumentsFolderUsageDescription": "MacFiles browses and manages the documents you choose.",
    "NSDownloadsFolderUsageDescription": "MacFiles browses and manages your downloaded files.",
    "NSRemovableVolumesUsageDescription": "MacFiles browses and manages files on connected drives.",
    "NSNetworkVolumesUsageDescription": "MacFiles browses and manages files on mounted network drives.",
    "NSServices": [{"NSMenuItem": {"default": "Open in MacFiles"}, "NSMessage": "openInMacFiles",
                    "NSPortName": "MacFiles", "NSSendTypes": ["public.file-url", "NSFilenamesPboardType"]}],
    "CFBundleURLTypes": [{"CFBundleURLName": args.bundle_id + ".folder-link", "CFBundleTypeRole": "Viewer",
                          "CFBundleURLSchemes": ["macfiles"]}],
    "CFBundleDocumentTypes": [{"CFBundleTypeName": "Folder", "CFBundleTypeRole": "Viewer",
                               "LSHandlerRank": "Alternate", "LSItemContentTypes": ["public.folder"]}],
}
with (app / "Contents" / "Info.plist").open("wb") as file:
    plistlib.dump(info, file)
subprocess.run(["codesign", "--force", "--deep", "--sign", "-", str(app)], check=True)
subprocess.run(["codesign", "--verify", "--deep", "--strict", str(app)], check=True)
registration = pathlib.Path("/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister")
if registration.exists():
    subprocess.run([str(registration), "-f", str(app)], check=True)
app.touch()
print(app)
