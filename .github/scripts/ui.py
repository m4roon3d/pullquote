#!/usr/bin/env python3
"""Tiny UI Automator helper for the phone check.
  ui.py find <id-or-/regex/>   -> prints "x y" of the first match's centre, exit 1 if none
  ui.py text                   -> prints all visible texts and content descriptions
  ui.py checked                -> exit 0 if a checkbox on screen is ticked
"""
import re, subprocess, sys, xml.etree.ElementTree as ET

def dump():
    subprocess.run(['adb', 'shell', 'uiautomator', 'dump', '/sdcard/ui.xml'], capture_output=True)
    xml = subprocess.run(['adb', 'exec-out', 'cat', '/sdcard/ui.xml'], capture_output=True, text=True).stdout
    return ET.fromstring(xml[xml.index('<'):])

def nodes(root):
    for n in root.iter('node'):
        yield n

def centre(n):
    a, b = re.findall(r'\[(\d+),(\d+)\]', n.get('bounds'))
    return (int(a[0]) + int(b[0])) // 2, (int(a[1]) + int(b[1])) // 2

def main():
    cmd = sys.argv[1]
    root = dump()
    if cmd == 'xml':
        print(ET.tostring(root, encoding='unicode'))
        return
    if cmd == 'text':
        for n in nodes(root):
            for k in ('text', 'content-desc'):
                if n.get(k):
                    print(n.get(k))
        return
    if cmd == 'checked':
        # The WebView doesn't always report a ticked checkbox to accessibility, so look at the pixels:
        # a ticked box is filled with the accent colour, an empty one is light.
        box = next((n for n in nodes(root) if 'CheckBox' in (n.get('class') or '') and n.get('bounds') != '[0,0][0,0]'), None)
        if box is None:
            sys.exit(1)
        (x0, y0), (x1, y1) = [tuple(map(int, t)) for t in re.findall(r'\[(\d+),(\d+)\]', box.get('bounds'))]
        raw = subprocess.run(['adb', 'exec-out', 'screencap'], capture_output=True).stdout
        w, h = int.from_bytes(raw[0:4], 'little'), int.from_bytes(raw[4:8], 'little')
        off = len(raw) - w * h * 4
        total = red = 0
        for yy in range(max(0, y0), min(h, y1), 2):
            for xx in range(max(0, x0), min(w, x1), 2):
                r, g, b = raw[off + (yy * w + xx) * 4: off + (yy * w + xx) * 4 + 3]
                total += 1
                red += r > 90 and g < 110 and b < 110
        print(f'checkbox {box.get("bounds")} screen {w}x{h}: {red}/{total} accent pixels')
        sys.exit(0 if total and red / total > 0.2 else 1)
    q = sys.argv[2]
    screen_h = max(int(re.findall(r'\[(\d+),(\d+)\]', n.get('bounds'))[1][1]) for n in nodes(root) if n.get('bounds'))
    for n in nodes(root):
        if q.startswith('/'):
            pat = re.compile(q.strip('/'), re.I)
            hit = pat.search(n.get('text') or '') or pat.search(n.get('content-desc') or '')
        else:
            hit = (n.get('resource-id') or '').split('/')[-1] == q
        if hit and n.get('bounds') != '[0,0][0,0]':
            x, y = centre(n)
            if 0 < y < screen_h - 40:
                print(x, y)
                return
    sys.exit(1)

main()
