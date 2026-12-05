package com.ashenveil.game

import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.JSObject
import org.json.JSONArray
import java.net.Inet4Address
import java.net.NetworkInterface

/**
 * Capacitor plugin that runs the offline LAN relay so the APK can host a room
 * without any external file. JS calls LocalRelay.startHost({port}) then connects
 * its own WebSocket to ws://127.0.0.1:port; friends join via the device LAN IP.
 */
@CapacitorPlugin(name = "LocalRelay")
class LocalRelayPlugin : Plugin() {

    private var server: RelayServer? = null

    @PluginMethod
    fun startHost(call: PluginCall) {
        val port = call.getInt("port", 5173)
        try { server?.stop() } catch (_: Exception) {}
        val s = RelayServer(port)
        try { s.start() } catch (e: Exception) {
            call.reject("start failed: " + e.message)
            return
        }
        server = s
        val o = JSObject()
        o.put("port", port)
        o.put("ips", JSONArray(getIPs()))
        call.resolve(o)
    }

    @PluginMethod
    fun stopHost(call: PluginCall) {
        try { server?.stop() } catch (_: Exception) {}
        server = null
        call.resolve()
    }

    @PluginMethod
    fun getIPs(call: PluginCall) {
        val o = JSObject()
        o.put("ips", JSONArray(getIPs()))
        call.resolve(o)
    }

    private fun getIPs(): List<String> {
        val out = ArrayList<String>()
        try {
            val ifaces = NetworkInterface.getNetworkInterfaces()
            while (ifaces.hasMoreElements()) {
                val nif = ifaces.nextElement()
                val addrs = nif.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (!addr.isLoopbackAddress && addr is Inet4Address) {
                        val h = addr.hostAddress
                        if (!h.isNullOrEmpty()) out.add(h)
                    }
                }
            }
        } catch (_: Exception) {}
        return out
    }
}