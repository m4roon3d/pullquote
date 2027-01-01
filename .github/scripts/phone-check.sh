#!/usr/bin/env bash
# Phone check for the pullquote APK on an Android emulator.
# Writes screenshots and results.txt to ./phone-shots. Run inside android-emulator-runner.
set -u
PKG=io.github.m4roon3d.pullquote
OUT=phone-shots
mkdir -p "$OUT"
R="$OUT/results.txt"; : > "$R"
ok() { if [ "$2" = 0 ]; then echo "PASS $1" >> "$R"; else echo "FAIL $1 ${3:-}" >> "$R"; fi; }
shot() { adb exec-out screencap -p > "$OUT/$1.png"; }
ui() { python3 .github/scripts/ui.py "$@"; }
tap() { local xy; xy=$(ui find "$1") || return 1; adb shell input tap $xy; }
focused() { adb shell dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' | head -2; }
waitfor() { for i in $(seq 1 ${2:-30}); do ui find "$1" > /dev/null && return 0; sleep 1; done; return 1; }
# Scroll the page up until the element shows, then tap it.
scrolltap() { for i in 1 2 3 4 5 6 7 8; do tap "$1" && return 0; adb shell input swipe 540 1700 540 700 300; sleep 1; done; return 1; }

HEADLINE="$(python3 -c "import json;f=json.load(open('live-feed.json'));s=sorted(f['stories'],key=lambda s:(s.get('rank',99)));print(s[0]['headline'][:40])")"
echo "Lead story in the live edition: $HEADLINE" >> "$R"

adb shell settings put global window_animation_scale 0
adb install -r pullquote.apk > /dev/null; ok "install" $?
adb logcat -c
adb shell am start -W -n $PKG/.MainActivity > /dev/null
waitfor "/$(printf %s "$HEADLINE" | sed 's/[][\.*^$()+?{}|/]/./g')/" 45; ok "live edition loads (lead story shown)" $?
for i in $(seq 1 30); do ui find "/You.re offline/" > /dev/null || break; sleep 2; done
sleep 2; shot 01-front
ui text > "$OUT/front-texts.txt"
! grep -qi "You.re offline" "$OUT/front-texts.txt"; ok "live edition, no offline notice" $?

# Reader
tap "/$(printf %s "$HEADLINE" | sed 's/[][\.*^$()+?{}|/]/./g')/" && sleep 3
waitfor "/^Next story/" 10; ok "story opens" $?
shot 02-reader
adb shell input keyevent 4; sleep 2
focused | grep -q "$PKG"; ok "back closes the story and stays in the app" $? "$(focused)"
! ui find "/^Next story/" > /dev/null; ok "story closed after back" $?
shot 03-after-back

# Scan drawer
tap "/^Scan a repo$/" && sleep 2
waitfor "/^Scan any repo$/" 8; ok "scan drawer opens" $?
shot 04-scan
for i in 1 2; do adb shell input keyevent 4; sleep 2; ui find "/^Scan any repo$/" > /dev/null || break; done
! ui find "/^Scan any repo$/" > /dev/null && focused | grep -q "$PKG"; ok "back closes the scan drawer and stays in the app" $?

# Search
tap "/^Search stories/" && sleep 2; shot 05-search
for i in 1 2; do adb shell input keyevent 4; sleep 2; ui find "/^Lead story$/" > /dev/null && break; done
ui find "/^Lead story$/" > /dev/null && focused | grep -q "$PKG"; ok "back closes search and stays in the app" $?

# Dark theme
tap "/^Toggle dark mode/" && sleep 2; shot 06-dark
tap "/^Toggle dark mode/" && sleep 1

# External link opens outside the app
tap "/$(printf %s "$HEADLINE" | sed 's/[][\.*^$()+?{}|/]/./g')/" && sleep 3
scrolltap "/Open on GitHub/"; ok "Open on GitHub button found" $?
sleep 6
F="$(focused)"; echo "After Open on GitHub, focus: $F" >> "$R"
shot 07-open-github
echo "$F" | grep "mCurrentFocus" | grep -vq "$PKG/.*MainActivity\|nexuslauncher"; ok "GitHub link opens in a browser tab" $? "$F"
adb shell input keyevent 4; sleep 3
focused | grep -q "$PKG"; ok "back returns to pullquote" $?
adb shell input keyevent 4; sleep 2

# Small phone
adb shell wm size 720x1280; adb shell wm density 320; sleep 3
adb shell am force-stop $PKG; adb shell am start -W -n $PKG/.MainActivity > /dev/null; sleep 8
shot 08-small-phone
adb shell wm size reset; adb shell wm density reset; sleep 2

# Offline: the last edition stays readable
adb shell cmd connectivity airplane-mode enable; sleep 3
adb shell am force-stop $PKG; adb shell am start -W -n $PKG/.MainActivity > /dev/null
waitfor "/You.re offline/" 40; ok "offline notice shows" $?
ui find "/$(printf %s "$HEADLINE" | sed 's/[][\.*^$()+?{}|/]/./g')/" > /dev/null; ok "edition still readable offline" $?
shot 09-offline
adb shell cmd connectivity airplane-mode disable

# Back from the front page leaves the app
adb shell am start -W -n $PKG/.MainActivity > /dev/null; sleep 3
adb shell input keyevent 4; sleep 2
! focused | grep -q "mCurrentFocus.*$PKG"; ok "back on the front page leaves the app" $?

adb logcat -d -s Capacitor/Console:* Capacitor:* chromium:* AndroidRuntime:E > "$OUT/logcat.txt"
grep -E "Uncaught|TypeError|ReferenceError|FATAL EXCEPTION" "$OUT/logcat.txt" > "$OUT/errors.txt"
[ ! -s "$OUT/errors.txt" ]; ok "no script errors or crashes in logcat" $? "$(head -3 "$OUT/errors.txt")"
cat "$R"
