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
        # exit 0 when a checkbox on screen is ticked
        # Web checkboxes show up as checkable nodes; pressed chips are toggle buttons, so skip those.
        sys.exit(0 if any(n.get('checked') == 'true' and 'Toggle' not in (n.get('class') or '') and 'Button' not in (n.get('class') or '') for n in nodes(root)) else 1)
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
