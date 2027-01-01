package io.github.m4roon3d.pullquote;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.util.Log;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

/** Home screen widget: the edition's top three stories. Tap a headline to open it in the app. */
public class HeadlinesWidget extends AppWidgetProvider {

    static final String ACTION_REFRESH = "io.github.m4roon3d.pullquote.WIDGET_REFRESH";
    private static final String PREFS = "pullquote_widget";
    private static final String[] FEEDS = {
        "https://raw.githubusercontent.com/m4roon3d/pullquote/main/feed.json",
        "https://m4roon3d.github.io/pullquote/feed.json",
    };
    private static final int[] ROWS = { R.id.w_row1, R.id.w_row2, R.id.w_row3 };
    private static final int[] HEADS = { R.id.w_head1, R.id.w_head2, R.id.w_head3 };
    private static final int[] DESKS = { R.id.w_desk1, R.id.w_desk2, R.id.w_desk3 };

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        render(context, manager, ids); // cached copy straight away
        refreshAsync(context);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (ACTION_REFRESH.equals(intent.getAction())) refreshAsync(context);
    }

    /** Asks every placed widget to fetch the newest edition. Safe to call when none are placed. */
    static void requestUpdate(Context context) {
        Intent i = new Intent(context, HeadlinesWidget.class).setAction(ACTION_REFRESH);
        context.sendBroadcast(i);
    }

    private void refreshAsync(Context context) {
        final PendingResult pending = goAsync();
        final Context app = context.getApplicationContext();
        new Thread(() -> {
            try {
                String best = null;
                String bestStamp = "";
                for (String u : FEEDS) {
                    try {
                        String body = get(u + "?t=" + System.currentTimeMillis());
                        JSONObject f = new JSONObject(body);
                        String stamp = f.optJSONObject("edition") != null ? f.getJSONObject("edition").optString("generatedAt", "") : "";
                        if (best == null || stamp.compareTo(bestStamp) > 0) { best = body; bestStamp = stamp; }
                    } catch (Exception ignored) { /* try the other copy */ }
                }
                if (best != null) {
                    JSONObject feed = new JSONObject(best);
                    JSONArray top = topThree(feed.optJSONArray("stories"));
                    app.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                        .putString("top", top.toString())
                        .putString("generatedAt", bestStamp)
                        .putLong("fetchedAt", System.currentTimeMillis())
                        .apply();
                    Log.i("PullquoteWidget", "cached " + top.length() + " stories from " + bestStamp);
                }
                AppWidgetManager m = AppWidgetManager.getInstance(app);
                render(app, m, m.getAppWidgetIds(new ComponentName(app, HeadlinesWidget.class)));
            } catch (Exception e) {
                Log.w("PullquoteWidget", "refresh failed: " + e);
            } finally {
                pending.finish();
            }
        }).start();
    }

    private static String get(String url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(15000);
        c.setUseCaches(false);
        try (InputStream in = c.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } finally {
            c.disconnect();
        }
    }

    private static JSONArray topThree(JSONArray stories) throws Exception {
        List<JSONObject> list = new ArrayList<>();
        if (stories != null) for (int i = 0; i < stories.length(); i++) list.add(stories.getJSONObject(i));
        Collections.sort(list, (a, b) -> Integer.compare(a.optInt("rank", 999), b.optInt("rank", 999)));
        JSONArray out = new JSONArray();
        for (JSONObject s : list) {
            if (out.length() == 3) break;
            JSONObject o = new JSONObject();
            o.put("id", s.optString("id"));
            o.put("headline", s.optString("headline"));
            o.put("desk", s.optString("desk"));
            out.put(o);
        }
        return out;
    }

    private static String deskLabel(String d) {
        switch (d) {
            case "agents": return "AI AGENTS";
            case "social": return "SOCIAL AUTOMATION";
            case "growth": return "CONTENT & GROWTH";
            case "local": return "LOCAL AI";
            case "workflows": return "WORKFLOWS";
            case "devops": return "DEVOPS";
            case "release": return "RELEASE MANAGEMENT";
            case "mobile": return "MOBILE APPS";
            case "webapps": return "WEB APPS";
            default: return d.toUpperCase(Locale.US);
        }
    }

    private static PendingIntent open(Context context, String uri, int code) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(uri), context, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void render(Context context, AppWidgetManager manager, int[] ids) {
        if (ids == null || ids.length == 0) return;
        SharedPreferences p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_headlines);
        v.setOnClickPendingIntent(R.id.w_title, open(context, "pullquote://home", 100));
        Intent refresh = new Intent(context, HeadlinesWidget.class).setAction(ACTION_REFRESH);
        v.setOnClickPendingIntent(R.id.w_updated, PendingIntent.getBroadcast(context, 101, refresh, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));

        String gen = p.getString("generatedAt", "");
        String when = "Tap to refresh";
        if (!gen.isEmpty()) {
            try {
                SimpleDateFormat in = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US);
                in.setTimeZone(TimeZone.getTimeZone("UTC"));
                Date d = in.parse(gen.substring(0, 19));
                when = "Updated " + android.text.format.DateFormat.getTimeFormat(context).format(d);
            } catch (Exception ignored) { }
        }
        v.setTextViewText(R.id.w_updated, when);

        JSONArray top;
        try { top = new JSONArray(p.getString("top", "[]")); } catch (Exception e) { top = new JSONArray(); }
        v.setViewVisibility(R.id.w_empty, top.length() == 0 ? View.VISIBLE : View.GONE);
        for (int i = 0; i < 3; i++) {
            JSONObject s = top.optJSONObject(i);
            if (s == null) { v.setViewVisibility(ROWS[i], View.GONE); continue; }
            v.setViewVisibility(ROWS[i], View.VISIBLE);
            v.setTextViewText(HEADS[i], s.optString("headline"));
            v.setTextViewText(DESKS[i], deskLabel(s.optString("desk")));
            v.setOnClickPendingIntent(ROWS[i], open(context, "pullquote://story/" + s.optString("id"), 200 + i));
        }
        manager.updateAppWidget(ids, v);
    }
}
