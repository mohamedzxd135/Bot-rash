package com.ashenveil.game

import org.java_websocket.WebSocket
import org.java_websocket.handshake.ClientHandshake
import org.java_websocket.server.WebSocketServer
import java.net.InetSocketAddress
import java.util.Collections
import org.json.JSONObject
import org.json.JSONArray

/**
 * Local, offline multiplayer relay with named rooms (join codes).
 * Mirrors relay.js so the Android APK can HOST a room by itself, with no
 * external process. Only listens on the device's LAN; no internet used.
 */
class RelayServer(port: Int) : WebSocketServer(InetSocketAddress("0.0.0.0", port)) {

    class Client(val id: Int, val conn: WebSocket) {
        var name = "Ashbearer"
        var room: String? = null
        var alive = true
    }

    private val clients = Collections.synchronizedSet(HashSet<Client>())
    private val rooms = HashMap<String, MutableSet<Client>>()
    private var nextId = 1

    override fun onOpen(conn: WebSocket, handshake: ClientHandshake) {
        val id = nextId++
        clients.add(Client(id, conn))
    }

    override fun onClose(conn: WebSocket, code: Int, reason: String, remote: Boolean) {
        val c = find(conn) ?: return
        c.alive = false
        clients.remove(c)
        val room = c.room
        if (room != null) {
            synchronized(rooms) {
                rooms[room]?.let {
                    it.remove(c)
                    if (it.isEmpty()) rooms.remove(room)
                }
            }
            broadcast("{\"t\":\"leave\",\"id\":" + c.id + "}", null, room)
        }
    }

    override fun onError(conn: WebSocket?, ex: Exception?) { /* ignore */ }
    override fun onStart() {}

    private fun find(conn: WebSocket): Client? {
        synchronized(clients) {
            for (c in clients) if (c.conn === conn) return c
        }
        return null
    }

    private fun playerList(room: String): String {
        val set = synchronized(rooms) { rooms[room] } ?: return "[]"
        val arr = StringBuilder("[")
        var first = true
        val snapshot = synchronized(set) { ArrayList(set) }
        for (c in snapshot) {
            if (!c.alive) continue
            if (!first) arr.append(",")
            first = false
            arr.append("{\"id\":").append(c.id)
                .append(",\"name\":").append(JSONObject.quote(c.name))
                .append(",\"state\":null}")
        }
        arr.append("]")
        return arr.toString()
    }

    private fun broadcast(msg: String, exceptId: Int?, room: String?) {
        val targets: List<Client> = if (room != null) {
            synchronized(rooms) { rooms[room]?.let { ArrayList(it) } } ?: emptyList()
        } else {
            synchronized(clients) { ArrayList(clients) }
        }
        for (c in targets) {
            if (!c.alive || c.id == exceptId) continue
            try { if (c.conn.isOpen) c.conn.send(msg) } catch (_: Exception) {}
        }
    }

    override fun onMessage(conn: WebSocket, message: String) {
        val c = find(conn) ?: return
        val o = try { JSONObject(message) } catch (_: Exception) { return }
        when (o.optString("t")) {
            "join" -> {
                val room = o.optString("room", "main").ifBlank { "main" }.take(24)
                c.name = o.optString("name", "Ashbearer").ifBlank { "Ashbearer" }.take(16)
                c.room = room
                synchronized(rooms) {
                    rooms.getOrPut(room) { Collections.synchronizedSet(HashSet()) }.add(c)
                }
                conn.send("{\"t\":\"welcome\",\"id\":" + c.id +
                    ",\"room\":" + JSONObject.quote(room) +
                    ",\"players\":" + playerList(room) + "}")
                broadcast("{\"t\":\"join\",\"id\":" + c.id +
                    ",\"name\":" + JSONObject.quote(c.name) + "}", c.id, room)
            }
            "state" -> {
                val room = c.room ?: return
                val p = o.optJSONArray("p")
                val ps = if (p == null || p.length() < 3) "null"
                else "[" + p.getDouble(0) + "," + p.getDouble(1) + "," + p.getDouble(2) + "]"
                val msg = "{\"t\":\"state\",\"id\":" + c.id +
                    ",\"p\":" + ps +
                    ",\"ry\":" + o.optDouble("ry", 0.0) +
                    ",\"anim\":" + JSONObject.quote(o.optString("anim", "idle")) +
                    ",\"hp\":" + o.optInt("hp", 100) + "}"
                broadcast(msg, c.id, room)
            }
            "edmg" -> {
                val room = c.room ?: return
                val msg = "{\"t\":\"edmg\",\"eid\":" + o.optInt("eid") +
                    ",\"dmg\":" + o.optInt("dmg") +
                    ",\"crit\":" + o.optBoolean("crit") +
                    ",\"from\":" + c.id + "}"
                broadcast(msg, c.id, room)
            }
            "ping" -> conn.send("{\"t\":\"pong\"}")
        }
    }
}