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
# Close a system dialog (the emulator's launcher sometimes shows "isn't responding") before acting.
calm() {
  if adb shell dumpsys window | grep -q 'mCurrentFocus.*Application Not Responding'; then
    # "Wait" leaves the launcher hung and the dialog comes back; closing it restarts the launcher.
    local xy; xy=$(ui find "/^Close app$/") && adb shell input tap $xy || adb shell am force-stop com.google.android.apps.nexuslauncher
    sleep 3
  fi
  adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS > /dev/null 2>&1
}
tap() { calm; local xy; xy=$(ui find "$1") || return 1; adb shell input tap $xy; }
focused() { adb shell dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' | head -2; }
waitfor() { for i in $(seq 1 ${2:-30}); do ui find "$1" > /dev/null && return 0; sleep 1; done; return 1; }
# Scroll the page up until the element shows, then tap it.
scrolltap() { for i in 1 2 3 4 5 6 7 8; do tap "$1" && return 0; adb shell input swipe 540 1700 540 700 300; sleep 1; done; return 1; }

# The hourly scan can publish a new edition while this runs, so accept any story from
# the live edition fetched before the run or the one in the repo, and use the first one shown.
onscreen_headline() {
  ui text > /tmp/texts.txt
  python3 - <<'PY'
import json
heads = []
for f in ('live-feed.json', 'feed.json'):
    try:
        heads += [s['headline'][:40] for s in json.load(open(f))['stories']]
    except Exception:
        pass
texts = open('/tmp/texts.txt', encoding='utf-8', errors='ignore').read().splitlines()
for t in texts:
    for h in heads:
        if t.startswith(h):
            print(h)
            raise SystemExit
PY
}

adb shell settings put global window_animation_scale 0
sleep 10; calm
adb install -r pullquote.apk > /dev/null; ok "install" $?
adb logcat -c
adb shell am start -W -n $PKG/.MainActivity > /dev/null
HEADLINE=""
for i in $(seq 1 20); do calm; HEADLINE="$(onscreen_headline)"; [ -n "$HEADLINE" ] && break; sleep 2; done
echo "Lead story on screen: $HEADLINE" >> "$R"
[ -n "$HEADLINE" ]; ok "live edition loads (a story from the edition is shown)" $?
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
# The first back hides the keyboard, the second closes search. The results list exists only while search is open.
adb shell input keyevent 4; sleep 2; adb shell input keyevent 4; sleep 2
ui find "/^Search results$/" > /dev/null && { adb shell input keyevent 4; sleep 2; }
! ui find "/^Search results$/" > /dev/null && focused | grep -q "$PKG"; ok "back closes search and stays in the app" $?

# Dark theme
tap "/^Toggle dark mode/" && sleep 2; shot 06-dark
tap "/^Toggle dark mode/" && sleep 1

# External link opens outside the app
tap "/$(printf %s "$HEADLINE" | sed 's/[][\.*^$()+?{}|/]/./g')/" && sleep 3
scrolltap "/Open on GitHub/"; ok "Open on GitHub button found" $?
# The browser can take a while to start the first time.
for i in $(seq 1 10); do sleep 2; focused | grep "mCurrentFocus" | grep -q "$PKG/.*MainActivity" || break; done
sleep 2
F="$(focused)"; echo "After Open on GitHub, focus: $F" >> "$R"
shot 07-open-github
echo "$F" | grep "mCurrentFocus" | grep -vq "$PKG/.*MainActivity\|nexuslauncher"; ok "GitHub link opens in a browser tab" $? "$F"
adb shell input keyevent 4; sleep 3
focused | grep -q "$PKG"; ok "back returns to pullquote" $?
adb shell input keyevent 4; sleep 2

# Alerts & watchlist drawer (the app shows the notification settings)
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS 2>/dev/null
tap "/^Alerts and watchlist/" && sleep 2
waitfor "/Notify me when a big story lands/" 8; ok "alerts drawer shows notification settings" $?
shot 10-alerts
tap "/Notify me when a big story lands/" && sleep 3
for i in 1 2 3 4 5; do ui checked && break; sleep 1; done
ui xml > "$OUT/alerts-ui.xml" 2>/dev/null
ui checked >> "$R"; ok "alerts turn on" $?
shot 11-alerts-on
for i in 1 2; do adb shell input keyevent 4; sleep 2; ui find "/Notify me when a big story lands/" > /dev/null || break; done

# Background check is scheduled with Android
adb shell dumpsys jobscheduler > "$OUT/jobs.txt" 2>/dev/null
grep -q "$PKG" "$OUT/jobs.txt"; ok "background check scheduled" $?

# Home screen widget: registered, fetches the edition, and its links open a story
adb shell dumpsys appwidget > "$OUT/appwidget.txt" 2>/dev/null
grep -q "HeadlinesWidget" "$OUT/appwidget.txt"; ok "home screen widget is installed" $?
for i in $(seq 1 10); do adb logcat -d -s PullquoteWidget:* | grep -q "cached 3 stories" && break; sleep 2; done
adb logcat -d -s PullquoteWidget:* | grep -q "cached 3 stories"; ok "widget fetched the top three stories" $? "$(adb logcat -d -s PullquoteWidget:* | tail -2)"
TOP="$(curl -s https://raw.githubusercontent.com/m4roon3d/pullquote/main/feed.json | python3 -c 'import json,sys; s=sorted(json.load(sys.stdin)["stories"], key=lambda x: x.get("rank", 999))[0]; print(s["id"] + "\t" + s["headline"])')"
TOP_ID="${TOP%%$'\t'*}"; TOP_HEAD="${TOP#*$'\t'}"
adb shell am start -W -a android.intent.action.VIEW -d "pullquote://story/$TOP_ID" $PKG > /dev/null; sleep 4
waitfor "/^Next story/" 10; ok "widget link opens the story" $? "$TOP_ID"
shot 12-widget-link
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
# UiAutomation is the test tool itself; its crashes aren't the app's.
UIA_PIDS="$(grep 'FATAL EXCEPTION: UiAutomation' -A1 "$OUT/logcat.txt" | grep -o 'PID: [0-9]*' | awk '{print $2}' | paste -sd'|')"
grep -E "Uncaught|TypeError|ReferenceError|FATAL EXCEPTION" "$OUT/logcat.txt" | grep -vE "FATAL EXCEPTION: UiAutomation${UIA_PIDS:+|^\S+ \S+ +($UIA_PIDS) }" > "$OUT/errors.txt"
[ ! -s "$OUT/errors.txt" ]; ok "no script errors or crashes in logcat" $? "$(head -3 "$OUT/errors.txt")"
cat "$R"
