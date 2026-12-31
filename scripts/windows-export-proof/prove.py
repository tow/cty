"""Exports a made-up return from the built CTY on real Windows, through its own
menu and Windows' own folder window, and checks what lands on the disk. After
each export it presses Show the folder and asks Windows what Explorer shows.

It never types a sign-in and never presses File.

    python prove.py APP RETURN EXPECTED EVIDENCE

EXPECTED holds the files a complete export writes (expected.test.ts). Each case
gets a freshly started CTY, so no folder chosen in one case helps the next.
Exit 0 only if the premises hold and every case does what an owner needs.
"""
import ctypes
import json
import subprocess
import sys
import time
from ctypes import wintypes
from pathlib import Path

import win32com.client
from PIL import ImageGrab
from pywinauto import Desktop, keyboard

APP, RETURN, EXPECTED, EVIDENCE = (Path(a).resolve() for a in sys.argv[1:5])
FOLDER = "Export Proof Ltd — CT600, period to 31 March 2025 (draft)"
FILES = {p.name: p.read_bytes() for p in EXPECTED.iterdir()}
DENY_FILES = "*S-1-1-0:(OI)(CI)(WD)"  # Everyone, here and below: no making files; making folders stays allowed.
log_file = open(EVIDENCE / "log.txt", "w", encoding="utf-8")


def log(*parts):
    line = " ".join(str(p) for p in parts)
    print(line, flush=True)
    log_file.write(line + "\n")
    log_file.flush()


def shot(name):
    ImageGrab.grab(all_screens=True).save(EVIDENCE / f"{name}.png")


def wait(what, get, seconds=30):
    end = time.time() + seconds
    while time.time() < end:
        try:
            got = get()
        except Exception:  # a window that is still being made or going away
            got = None
        if got:
            return got
        time.sleep(0.4)
    raise TimeoutError(what)


# ---------- the disk ----------

def volume(root):
    serial, fs = wintypes.DWORD(), ctypes.create_unicode_buffer(64)
    ok = ctypes.windll.kernel32.GetVolumeInformationW(root, None, 0, ctypes.byref(serial), None, None, fs, 64)
    if not ok:
        raise ctypes.WinError()
    return serial.value, fs.value


def documents():
    buf = ctypes.create_unicode_buffer(260)
    ctypes.windll.shell32.SHGetFolderPathW(None, 5, None, 0, buf)
    return Path(buf.value)


def listing(folder):
    return {str(p.relative_to(folder)): (None if p.is_dir() else p.read_bytes()) for p in folder.rglob("*")}


def show(folder, tree):
    log(f"  on disk under {folder}:", "nothing" if not tree else "")
    for name, data in sorted(tree.items()):
        log("   ", name, "(folder)" if data is None else f"{len(data)} bytes")


def deny(folder):
    subprocess.run(["icacls", str(folder), "/deny", DENY_FILES], check=True, stdout=subprocess.DEVNULL)


def premises():
    c, d, home = volume("C:\\"), volume("D:\\"), Path.home().resolve()
    log("C: volume", hex(c[0]), c[1], "| D: volume", hex(d[0]), d[1])
    log("Home", home, "| Documents", documents())
    assert c[0] != d[0], "D: is not another volume"
    temp = Path("C:/temp").resolve()
    assert home.drive == "C:" and home not in temp.parents and temp not in home.parents, "C:\\temp is not outside home"
    assert home in documents().resolve().parents, "Documents is not in home"
    made = Path("C:/deny/probe")
    made.mkdir()
    try:
        (made / "probe.txt").write_text("x")
    except PermissionError as e:
        log("The deny rule works: folder made, file refused:", e.strerror)
    else:
        raise AssertionError("a file could be made under the deny rule")
    made.rmdir()


# ---------- Explorer ----------

def explorers():
    """Every open Explorer window: its address and what is selected in it."""
    found = []
    for w in win32com.client.Dispatch("Shell.Application").Windows():
        try:
            view = w.Document
            found.append({"title": w.LocationName, "address": view.Folder.Self.Path,
                          "selected": [i.Path for i in view.SelectedItems()]})
        except Exception:  # still opening
            found.append({"title": None, "address": None, "selected": []})
    return found


def close_explorers():
    for _ in range(20):
        windows = list(win32com.client.Dispatch("Shell.Application").Windows())
        if not windows:
            return
        for w in windows:
            try:
                w.Quit()
            except Exception:
                pass
        time.sleep(0.5)
    raise TimeoutError("Explorer stayed open")


def explorer_after(action, name):
    """What Explorer shows once it has settled after this, with a picture."""
    close_explorers()
    action()
    try:
        wait("something selected in Explorer", lambda: any(e["selected"] for e in explorers()), 15)
    except TimeoutError:
        pass
    time.sleep(2)
    seen = explorers()
    shot(name)
    close_explorers()
    return seen


def leads_to(seen, folder):
    """One window, on the folder's parent, with nothing else selected."""
    return (len(seen) == 1 and seen[0]["address"] is not None and Path(seen[0]["address"]) == folder.parent
            and [Path(p) for p in seen[0]["selected"]] in ([], [folder]))


def selected(seen):
    return "selected" if any(e["selected"] for e in seen) else "listed, not selected"


def shell_call(folder):
    """Windows' own function for the job, in a process of its own."""
    code = ("import ctypes,sys,time; s=ctypes.OleDLL('shell32'); ctypes.OleDLL('ole32').CoInitialize(None); "
            "f=ctypes.windll.shell32.ILCreateFromPathW; f.restype=ctypes.c_void_p; f.argtypes=[ctypes.c_wchar_p]; "
            "s.SHOpenFolderAndSelectItems(ctypes.c_void_p(f(sys.argv[1])),0,None,0); time.sleep(5)")
    subprocess.Popen([sys.executable, "-c", code, str(folder)])


def never_seen_before():
    """Explorer without CTY: does it select in a folder it has not shown before? Told, not judged."""
    ways = {"select": lambda f: subprocess.Popen(f'explorer /select,"{f}"'), "shell-call": shell_call}
    for name, ask in ways.items():
        for root in ("C:/", "D:/"):
            folder = Path(root) / f"unseen-{name}" / FOLDER
            folder.mkdir(parents=True)
            for time_ in ("first", "second"):
                seen = explorer_after(lambda: ask(folder), f"unseen-{name}-{root[0].lower()}-{time_}")
                log("  ", name, folder.parent, time_, "time:", "RIGHT" if leads_to(seen, folder) else "WRONG", "|", selected(seen), seen)


# ---------- the app ----------

class Cty:
    def __init__(self):
        self.process = subprocess.Popen([str(APP)])
        self.window = wait("CTY's window", self._main, 60)
        self.window.set_focus()
        time.sleep(2)

    def _windows(self):
        return [w for w in Desktop(backend="win32").windows(visible_only=True) if w.process_id() == self.process.pid]

    def _main(self):
        for w in self._windows():
            if w.class_name() == "#32770":
                continue
            if w.window_text() == "CTY":
                return w

    def dialog(self):
        return next((w for w in self._windows() if w.class_name() == "#32770"), None)

    def page(self):
        """The page as Windows' accessibility interface gives it, as a screen reader would."""
        return Desktop(backend="uia").window(handle=self.window.handle).descendants()

    def text(self):
        return [t for t in (e.window_text() for e in self.page()) if t]

    def fields(self):
        return [e.iface_value.CurrentValue for e in self.page() if e.element_info.control_type == "Edit"]

    def accept_notice(self):
        def ready():
            # "Continue" on the first run; the steps after that.
            for e in self.page():
                if e.element_info.control_type == "Button" and e.window_text() == "Continue":
                    e.click_input()
                    time.sleep(1)
                    return True
            return any("Your company" in t for t in self.text())
        wait("CTY's page", ready, 60)

    def menu(self, key, item):
        self.window.set_focus()
        # As an owner's click in the page would, put the keyboard there.
        next(e for e in self.page() if e.window_text() == "Draft — not filed.").click_input()
        time.sleep(0.5)
        keyboard.send_keys(key)
        try:
            return wait("a window after " + key, self.dialog, 5)
        except TimeoutError:
            log("  ", key, "opened nothing; using the menu bar")
        self.window.set_focus()
        names = [i.text() for i in self.window.menu().items()]
        sub = self.window.menu().item(names.index("File")).sub_menu()
        next(i for i in sub.items() if i.text().startswith(item)).click_input()
        return wait("a window after the menu", self.dialog, 15)

    def answer(self, dialog, path, name):
        """Type a path into Windows' own file or folder window and press its button."""
        title = dialog.window_text()
        spec = Desktop(backend="win32").window(handle=dialog.handle)
        edit = next(c for c in dialog.descendants() if c.class_name() == "Edit" and c.is_visible() and c.control_id() in (1148, 1152))
        edit.set_focus()
        edit.set_edit_text("")
        edit.type_keys(str(path), with_spaces=True)
        time.sleep(1)
        shot(name)
        button = spec.child_window(class_name="Button", control_id=1)
        log("   window", repr(title), "| typed", repr(edit.window_text()), "| pressing", repr(button.window_text()))
        for _ in range(5):
            button.click()
            time.sleep(1.5)
            if not dialog.is_visible():
                return
        raise TimeoutError(f"{title} stayed open")

    def open(self, name):
        self.answer(self.menu("^o", "Open"), RETURN, name)
        time.sleep(1)
        # "Open another return?" when CTY kept one from an earlier start.
        ask = self.dialog()
        if ask:
            log("   asked", repr(ask.window_text()))
            keyboard.send_keys("{ENTER}")
        wait("the return on the page", lambda: "Export Proof Ltd" in self.fields(), 20)

    def export(self, folder, name):
        self.answer(self.menu("^e", "Export"), folder, name + "-window")
        message = wait("the outcome", lambda: next((t for t in self.text() if t.startswith(("Exported to", "The return could not be exported"))), None), 30)
        time.sleep(1)
        shot(name + "-result")
        return message

    def show_the_folder(self):
        next(e for e in self.page() if e.element_info.control_type == "Button" and e.window_text() == "Show the folder").click_input()

    def close(self):
        self.window.close()
        try:
            self.process.wait(15)
        except subprocess.TimeoutExpired:
            self.process.kill()


# ---------- the cases ----------

def case(name, folder, writable):
    log(f"\n== {name}: {folder}")
    # In D:\ itself only what is new at the top is looked into.
    before = {p.name for p in folder.iterdir()}
    kept = {k: v for k, v in listing(folder).items()} if folder != Path("D:/") else {}
    problems, message, explorer = [], None, None
    cty = None
    try:
        cty = Cty()
        cty.accept_notice()
        cty.open(name + "-open")
        message = cty.export(folder, name)
        log("   CTY says:", message)
        if message.startswith("Exported to"):
            made = next(p for p in folder.iterdir() if p.name not in before)
            explorer = explorer_after(cty.show_the_folder, name + "-explorer")
            log("   Show the folder opened:", explorer or "nothing")
            again = explorer_after(cty.show_the_folder, name + "-explorer-again")
            log("   Pressed again:", again or "nothing")
            log("   The new folder is", selected(explorer), "at first and", selected(again), "the second time")
            if not (leads_to(explorer, made) and leads_to(again, made)):
                problems.append("Show the folder did not lead to the new folder")
    except Exception as e:
        shot(name + "-stuck")
        problems.append(f"could not be driven: {e!r}")
        if cty:
            log("   page:", cty.text()[:60])
            log("   windows:", [(w.class_name(), w.window_text()) for w in cty._windows()])
    finally:
        if cty:
            cty.close()
    new = sorted(p.name for p in folder.iterdir() if p.name not in before)
    for n in new:
        show(folder / n, listing(folder / n))
    if not new:
        log("   nothing new in the folder")
    if kept and {k: v for k, v in listing(folder).items() if k.split("\\")[0] not in new} != kept:
        problems.append("something that was there before has changed")
    if writable:
        if not (message or "").startswith("Exported to"):
            problems.append("CTY did not say it exported")
        expected_name = next(n for n in [FOLDER, *(f"{FOLDER} ({i})" for i in range(2, 9))] if n not in before)
        if new != [expected_name]:
            problems.append(f"expected one new folder, {expected_name!r}")
        elif (got := listing(folder / new[0])) != FILES:
            wrong = sorted(k for k in {*got, *FILES} if got.get(k) != FILES.get(k))
            problems.append(f"files missing, extra or different from a complete export: {wrong}")
        else:
            log("   all", len(FILES), "files there, byte for byte complete")
    else:
        if "os error 5" not in (message or ""):
            problems.append("CTY did not show Windows' own refusal")
        if new:
            problems.append("the failed export left something behind")
    for p in problems:
        log("   PROBLEM:", p)
    log("  ", "PASS" if not problems else "FAIL")
    return {"case": name, "folder": str(folder), "message": message, "explorer": explorer, "new": new, "problems": problems, "pass": not problems}


def main():
    ctypes.windll.kernel32.GetVersion()
    for folder in ("D:/CTY", "C:/temp", "C:/deny"):
        Path(folder).mkdir(exist_ok=True)
    documents().mkdir(exist_ok=True)
    Path("D:/CTY/already here.txt").write_text("the owner's own file")
    deny("C:/deny")
    premises()
    assert sorted(FILES) == ["accounts.html", "computations.html", "ct600.html", "return.cty"]
    results = [
        case("d-cty", Path("D:/CTY"), True),
        case("d-root", Path("D:/"), True),
        case("c-temp", Path("C:/temp"), True),
        case("documents", documents(), True),
        case("refused", Path("C:/deny"), False),
    ]
    (EVIDENCE / "results.json").write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8")
    log("\nSUMMARY")
    for r in results:
        log("PASS" if r["pass"] else "FAIL", r["case"], "|", r["message"], "| Explorer:", r["explorer"], "|", "; ".join(r["problems"]))
    log("\n== Explorer without CTY, on folders it has not shown before")
    never_seen_before()
    return 0 if all(r["pass"] for r in results) else 1


sys.exit(main())
