package com.pakcyberbot.lifemanager;

import android.content.Intent;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Hands the home-screen widgets their data, and tells the app what was tapped on one. */
@CapacitorPlugin(name = "Widgets")
public class WidgetsPlugin extends Plugin {

    @Override
    public void load() {
        opened(getActivity().getIntent());
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        opened(intent);
    }

    private void opened(Intent intent) {
        if (intent == null || !LifeWidgets.ACTION_OPEN.equals(intent.getAction())) return;
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        JSObject event = new JSObject();
        event.put("target", intent.getStringExtra(LifeWidgets.EXTRA_TARGET));
        notifyListeners("open", event, true);
    }

    @PluginMethod
    public void setData(PluginCall call) {
        LifeWidgets.save(getContext(), call.getString("json", ""));
        call.resolve();
    }
}
