"""Build the unsigned "Add to Kitchen" Shortcut and its Mac install ZIP.

    python3 scripts/build_kitchen_shortcut.py

Shared from Safari on a product page, it runs collect_page.js there, sends the
result to Macro Engine, and opens the label for checking. It saves nothing by
itself. No credentials are read or embedded: the import question asks for the
same Authorization header as Sync Macro Engine.

Serialization references: build_health_shortcut.py (helpers, verified on an
iPhone) and electrikmilk/cherri (ExtensionInput, ActionExtension,
WFSafariWebPageContentItem, WFJavaScript, openurl). Not yet run on an iPhone.
"""

import argparse
import importlib.util
import io
import zipfile
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

ROOT = Path(__file__).resolve().parents[1]
NAME = "Add to Kitchen"
UNSIGNED = f"{NAME}.unsigned.shortcut"
INSTALLER = "install-kitchen-shortcut-mac.command"
ORIGIN = "https://macros.dev.rockitwebhosting.net"  # the installed app
OUTPUT = ROOT / "macro-engine-add-to-kitchen-mac.zip"

START_HERE = f"""Install Add to Kitchen on your Mac

This installer contacts Apple to sign the bundled file, and nothing else.

1. Extract this ZIP and leave its files together.
2. Open Terminal. Type /bin/bash followed by a space, drag
   {INSTALLER} into Terminal, then press Return.
3. Shortcuts opens the signed file. When asked for the authorization header,
   paste the same line you used for Sync Macro Engine (Sync header.txt).
4. Wait for iCloud to sync the Shortcut to your iPhone.
5. On the iPhone, turn on Settings > Apps > Shortcuts > Advanced >
   Allow Running Scripts. It lets a Shortcut read the page you share.

Use it: connect Tailscale, open a product page in Safari, tap Share, then
Add to Kitchen. Allow access to the page and to Macro Engine when asked.
"""


def _load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


health = _load("build_health_shortcut")


def build(origin=ORIGIN):
    if not origin.startswith("https://"):
        raise ValueError("Use an HTTPS app origin")
    origin = origin.rstrip("/")
    token, text = health.token, health.text
    actions = []

    def uid(label):
        return str(uuid5(NAMESPACE_URL, "macro-engine-kitchen/" + label)).upper()

    def action(name, label, **params):
        actions.append({"WFWorkflowActionIdentifier": "is.workflow.actions." + name,
                        "WFWorkflowActionParameters": {"UUID": uid(label), **params}})
        return {"Type": "ActionOutput", "OutputUUID": uid(label), "OutputName": label}

    action("comment", "About", WFCommentActionText=(
        "Share a product page from Safari. This reads the page's text and product details, sends them "
        "to your Macro Engine over Tailscale, and opens the label for you to check. Nothing is saved "
        "until you tap Add to kitchen."))
    auth = action("gettext", "Authorization", WFTextActionText="Bearer PASTE_YOUR_SYNC_TOKEN")
    header_index = len(actions) - 1
    page = action("runjavascriptonwebpage", "Page", WFInput=token({"Type": "ExtensionInput"}),
                  WFJavaScript=(ROOT / "scripts/collect_page.js").read_text())
    sent = action("downloadurl", "Sent page", WFURL=origin + "/api/import/page", WFHTTPMethod="POST",
                  WFHTTPBodyType="JSON", WFHTTPHeaders=health.dictionary([("Authorization", auth, 0)]),
                  WFJSONValues=health.dictionary([("page", page, 0)]))
    error = action("getvalueforkey", "Error", WFDictionaryKey="error", WFInput=token(sent))
    group = uid("error-group")
    action("conditional", "If error", GroupingIdentifier=group, WFControlFlowMode=0, WFCondition=100,
           WFInput={"Type": "Variable", "Variable": token(error)})
    action("showresult", "Show error", Text=text("Couldn't add this page: ", error))
    action("exit", "Stop")
    action("conditional", "End if", GroupingIdentifier=group, WFControlFlowMode=2)
    review = action("getvalueforkey", "Review", WFDictionaryKey="review", WFInput=token(sent))
    action("openurl", "Open label", **{"Show-WFInput": True, "WFInput": text(origin + "/", review)})

    return {
        "WFWorkflowName": NAME,
        "WFWorkflowClientVersion": "3036.0.4.2",
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowIcon": {"WFWorkflowIconStartColor": 4282601983, "WFWorkflowIconGlyphNumber": 59446},
        "WFWorkflowTypes": ["ActionExtension"],
        "WFWorkflowInputContentItemClasses": ["WFSafariWebPageContentItem"],
        "WFWorkflowHasShortcutInputVariables": True,
        "WFWorkflowActions": actions,
        "WFWorkflowImportQuestions": [{"ActionIndex": header_index, "Category": "Parameter",
            "ParameterKey": "WFTextActionText", "DefaultValue": "Bearer ",
            "Text": "Paste your Macro Engine Authorization header, including Bearer and the space. "
                    "It is the same line Sync Macro Engine uses."}],
    }


def build_zip(origin=ORIGIN) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, data, mode in [
            (UNSIGNED, health.serialize(build(origin)), 0o600),
            (INSTALLER, (ROOT / "scripts" / INSTALLER).read_bytes(), 0o700),
            ("START HERE.txt", START_HERE.encode(), 0o600),
        ]:
            info = zipfile.ZipInfo(f"{NAME} Shortcut/{name}", (1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = (0o100000 | mode) << 16
            zf.writestr(info, data)
    return buf.getvalue()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--origin", default=ORIGIN)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    args.output.write_bytes(build_zip(args.origin))
    print(f"Wrote {args.output} (unsigned; no credentials)")
