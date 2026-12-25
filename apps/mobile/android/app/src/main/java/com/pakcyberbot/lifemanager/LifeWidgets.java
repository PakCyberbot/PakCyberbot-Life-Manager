package com.pakcyberbot.lifemanager;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.text.format.DateFormat;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;

/**
 * The home-screen widgets. They can't read the app's database, so the app leaves a week of slots
 * and the open tasks with a date in preferences (see widgets.ts), and these work out from the clock
 * what's current. That keeps them right on days the app isn't opened.
 */
public final class LifeWidgets {
    static final String ACTION_OPEN = "com.pakcyberbot.lifemanager.OPEN";
    static final String EXTRA_TARGET = "target";
    private static final String ACTION_TICK = "com.pakcyberbot.lifemanager.WIDGET_TICK";
    private static final String PREFS = "widgets";
    private static final String KEY = "data";
    private static final int MAX_ROWS = 8;

    private LifeWidgets() {}

    static void save(Context context, String json) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, json).apply();
        drawAll(context, json);
    }

    private static void drawAll(Context context, String json) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        int[] today = manager.getAppWidgetIds(new ComponentName(context, Today.class));
        int[] next = manager.getAppWidgetIds(new ComponentName(context, NextSlot.class));
        int[] add = manager.getAppWidgetIds(new ComponentName(context, QuickAdd.class));
        if (add.length > 0) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_quick_add);
            views.setOnClickPendingIntent(R.id.widget_add, open(context, "quickAdd"));
            manager.updateAppWidget(add, views);
        }
        if (today.length == 0 && next.length == 0) return;

        Data data = new Data(context, json);
        if (today.length > 0) manager.updateAppWidget(today, today(context, data));
        if (next.length > 0) manager.updateAppWidget(next, slot(context, data));

        AlarmManager alarms = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        PendingIntent tick = PendingIntent.getBroadcast(context, 0, new Intent(context, Today.class).setAction(ACTION_TICK), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        // RTC, not RTC_WAKEUP: nobody is looking while the screen is off.
        alarms.set(AlarmManager.RTC, data.nextChange, tick);
    }

    private static RemoteViews today(Context context, Data data) {
        String pkg = context.getPackageName();
        RemoteViews views = new RemoteViews(pkg, R.layout.widget_today);
        views.setTextViewText(R.id.widget_slot, data.slotTitle);
        views.setTextViewText(R.id.widget_slot_time, data.slotTime);
        views.setViewVisibility(R.id.widget_slot_time, data.slotTime.isEmpty() ? View.GONE : View.VISIBLE);
        views.removeAllViews(R.id.widget_tasks);
        for (int i = 0; i < Math.min(MAX_ROWS, data.tasks.length()); i++) {
            JSONObject task = data.tasks.optJSONObject(i);
            RemoteViews row = new RemoteViews(pkg, R.layout.widget_task);
            row.setTextViewText(R.id.widget_task_title, task.optString("title"));
            row.setViewVisibility(R.id.widget_task_late, task.optString("due").compareTo(data.todayKey) < 0 ? View.VISIBLE : View.GONE);
            views.addView(R.id.widget_tasks, row);
        }
        views.setTextViewText(R.id.widget_empty, data.message);
        views.setViewVisibility(R.id.widget_empty, data.tasks.length() == 0 ? View.VISIBLE : View.GONE);
        views.setOnClickPendingIntent(R.id.widget_slot_area, open(context, "timeTable"));
        views.setOnClickPendingIntent(R.id.widget_body, open(context, "dashboard"));
        views.setOnClickPendingIntent(R.id.widget_add, open(context, "quickAdd"));
        return views;
    }

    private static RemoteViews slot(Context context, Data data) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_slot);
        views.setTextViewText(R.id.widget_slot, data.slotTitle);
        views.setTextViewText(R.id.widget_slot_time, data.slotTime);
        views.setTextViewText(R.id.widget_slot_next, data.nextLine);
        views.setViewVisibility(R.id.widget_slot_next, data.nextLine.isEmpty() ? View.GONE : View.VISIBLE);
        views.setOnClickPendingIntent(R.id.widget_slot_area, open(context, "timeTable"));
        return views;
    }

    private static PendingIntent open(Context context, String target) {
        Intent intent = new Intent(context, MainActivity.class).setAction(ACTION_OPEN).putExtra(EXTRA_TARGET, target);
        return PendingIntent.getActivity(context, target.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** What to show at this moment. */
    private static final class Data {
        final JSONArray tasks = new JSONArray();
        final String todayKey = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date());
        String message;
        String slotTitle;
        String slotTime = "";
        String nextLine = "";
        long nextChange;

        Data(Context context, String json) {
            Calendar midnight = Calendar.getInstance();
            midnight.add(Calendar.DATE, 1);
            midnight.set(Calendar.HOUR_OF_DAY, 0);
            midnight.set(Calendar.MINUTE, 0);
            midnight.set(Calendar.SECOND, 5);
            nextChange = midnight.getTimeInMillis();
            message = context.getString(R.string.widget_no_tasks);
            slotTitle = context.getString(R.string.widget_nothing_next);

            JSONObject data;
            try {
                data = new JSONObject(json);
            } catch (JSONException e) {
                message = slotTitle = context.getString(R.string.widget_open_first);
                return;
            }
            if (data.optBoolean("locked")) {
                message = slotTitle = context.getString(R.string.widget_locked);
                return;
            }

            JSONArray all = data.optJSONArray("tasks");
            for (int i = 0; all != null && i < all.length(); i++) {
                JSONObject task = all.optJSONObject(i);
                if (task != null && task.optString("due").compareTo(todayKey) <= 0) tasks.put(task);
            }

            long now = System.currentTimeMillis();
            JSONObject current = null;
            JSONObject next = null;
            JSONArray slots = data.optJSONArray("slots");
            for (int i = 0; slots != null && i < slots.length(); i++) {
                JSONObject s = slots.optJSONObject(i);
                if (s == null) continue;
                long start = s.optLong("start");
                long end = s.optLong("end");
                if (start > now) {
                    if (next == null) next = s;
                } else if (end > now) current = s; // in order, so the one that started last wins
            }
            java.text.DateFormat time = DateFormat.getTimeFormat(context);
            if (current != null) {
                slotTitle = current.optString("label");
                slotTime = context.getString(R.string.widget_until, time.format(new Date(current.optLong("end"))));
                nextChange = Math.min(nextChange, current.optLong("end") + 1000);
                if (next != null) nextLine = context.getString(R.string.widget_next, next.optString("label"), when(time, next));
            } else if (next != null) {
                slotTitle = next.optString("label");
                slotTime = context.getString(R.string.widget_starts, when(time, next));
            }
            if (next != null) nextChange = Math.min(nextChange, next.optLong("start") + 1000);
        }

        private String when(java.text.DateFormat time, JSONObject slot) {
            Date start = new Date(slot.optLong("start"));
            String day = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(start);
            return (day.equals(todayKey) ? "" : new SimpleDateFormat("EEE ", Locale.getDefault()).format(start)) + time.format(start);
        }
    }

    public abstract static class Base extends AppWidgetProvider {
        @Override
        public void onReceive(Context context, Intent intent) {
            super.onReceive(context, intent);
            if (ACTION_TICK.equals(intent.getAction())) redraw(context);
        }

        @Override
        public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
            redraw(context);
        }

        private static void redraw(Context context) {
            drawAll(context, context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, ""));
        }
    }

    public static final class Today extends Base {}

    public static final class NextSlot extends Base {}

    public static final class QuickAdd extends Base {}
}
