// Nova Social backend.
//
// This is a plain Node.js program - NOT part of the Minecraft mod. It
// runs independently, and every player's game connects out to it over
// the internet (via WebSocket), regardless of which Minecraft server
// they're actually playing on. This is what makes friends/chat work
// between totally separate servers.
//
// SECURITY NOTE (read this before treating this as production-ready):
// this MVP trusts whatever UUID/username a client claims during
// "identify". A properly hardened version would verify that against
// Mojang's session servers so nobody can impersonate another player.
// That's a good next hardening step once the basic flow is proven out.

import { createServer } from "http";
import { WebSocketServer } from "ws";
import { readFileSync, writeFileSync, existsSync } from "fs";

const PORT = process.env.PORT || 3000;
const DATA_FILE = "./data.json";

// ---------------------------------------------------------------------
// Persistence: a single JSON file. Simple on purpose - a real deployment
// would swap this for a proper database, but this needs zero setup and
// is easy to reason about while everything else is being built out.
// ---------------------------------------------------------------------

function loadData() {
	if (!existsSync(DATA_FILE)) {
		return { users: {} };
	}
	try {
		return JSON.parse(readFileSync(DATA_FILE, "utf-8"));
	} catch (err) {
		console.error("Failed to read data.json, starting fresh:", err);
		return { users: {} };
	}
}

let data = loadData();
let dirty = false;

function markDirty() {
	dirty = true;
}

setInterval(() => {
	if (dirty) {
		writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
		dirty = false;
	}
}, 5000);

/** Gets a user's record, creating an empty one the first time we see their UUID. */
function getUser(uuid) {
	if (!data.users[uuid]) {
		data.users[uuid] = {
			username: "Unknown",
			friends: [],       // array of UUIDs
			incoming: [],      // friend requests received, awaiting a reply
			outgoing: [],      // friend requests sent, awaiting a reply
			blocked: [],
			lastSeenMillis: Date.now(),
			messages: {}       // conversationPartnerUuid -> array of {from, content, sentAtMillis}
		};
		markDirty();
	}
	return data.users[uuid];
}

function findUuidByUsername(username) {
	const lower = username.toLowerCase();
	for (const [uuid, user] of Object.entries(data.users)) {
		if (user.username.toLowerCase() === lower) {
			return uuid;
		}
	}
	return null;
}

// ---------------------------------------------------------------------
// Live connections: who's online right now, mapped by UUID.
// ---------------------------------------------------------------------

const onlineSockets = new Map(); // uuid -> WebSocket

function send(uuid, message) {
	const socket = onlineSockets.get(uuid);
	if (socket && socket.readyState === socket.OPEN) {
		socket.send(JSON.stringify(message));
	}
}

// ---------------------------------------------------------------------
// HTTP + WebSocket server. The plain HTTP part exists so Render (and
// anyone else) can "ping" this service with a normal web request to
// check it's alive - the actual mod traffic all goes over WebSocket.
// ---------------------------------------------------------------------

const httpServer = createServer((req, res) => {
	res.writeHead(200, { "Content-Type": "text/plain" });
	res.end("Nova Social backend is running.\n");
});

const wss = new WebSocketServer({ server: httpServer });

wss.on("connection", (socket) => {
	let myUuid = null;

	socket.on("message", (raw) => {
		let msg;
		try {
			msg = JSON.parse(raw.toString());
		} catch {
			return; // Ignore malformed input rather than crashing the connection.
		}

		switch (msg.type) {
			case "identify": {
				myUuid = msg.uuid;
				const user = getUser(myUuid);
				user.username = msg.username;
				onlineSockets.set(myUuid, socket);
				markDirty();

				// Tell all this player's friends they're now online.
				for (const friendId of user.friends) {
					send(friendId, { type: "friend_status", friendId: myUuid, username: user.username, online: true });
				}
				break;
			}

			case "sync_request": {
				if (!myUuid) return;
				const user = getUser(myUuid);
				for (const friendId of user.friends) {
					const friend = getUser(friendId);
					send(myUuid, {
						type: "friend_sync_entry",
						friendId,
						username: friend.username,
						online: onlineSockets.has(friendId),
						lastSeenMillis: friend.lastSeenMillis
					});
				}
				break;
			}

			case "friend_request_by_name": {
				if (!myUuid) return;
				const targetId = findUuidByUsername(msg.targetUsername);
				if (!targetId) {
					send(myUuid, { type: "friend_request_result", success: false, message: `No player named "${msg.targetUsername}" has connected to Nova Social yet.` });
					return;
				}
				handleFriendRequest(myUuid, targetId);
				break;
			}

			case "friend_response": {
				if (!myUuid) return;
				handleFriendResponse(myUuid, msg.requesterId, msg.accepted);
				break;
			}

			case "direct_message": {
				if (!myUuid) return;
				handleDirectMessage(myUuid, msg.recipientId, msg.content);
				break;
			}

			default:
				break; // Unknown message type - ignore rather than error.
		}
	});

	socket.on("close", () => {
		if (myUuid) {
			onlineSockets.delete(myUuid);
			const user = getUser(myUuid);
			user.lastSeenMillis = Date.now();
			markDirty();
			for (const friendId of user.friends) {
				send(friendId, { type: "friend_status", friendId: myUuid, username: user.username, online: false });
			}
		}
	});
});

function handleFriendRequest(senderId, targetId) {
	const sender = getUser(senderId);
	const target = getUser(targetId);

	if (senderId === targetId) {
		send(senderId, { type: "friend_request_result", success: false, message: "You can't friend yourself." });
		return;
	}
	if (sender.friends.includes(targetId)) {
		send(senderId, { type: "friend_request_result", success: false, message: "You're already friends with this player." });
		return;
	}
	if (sender.blocked.includes(targetId)) {
		send(senderId, { type: "friend_request_result", success: false, message: "Unblock this player first." });
		return;
	}
	if (sender.outgoing.includes(targetId)) {
		send(senderId, { type: "friend_request_result", success: false, message: "You already sent a request to this player." });
		return;
	}

	sender.outgoing.push(targetId);
	target.incoming.push(senderId);
	markDirty();

	send(targetId, { type: "friend_request_incoming", senderId, senderUsername: sender.username });
	send(senderId, { type: "friend_request_result", success: true, message: `Friend request sent to ${target.username}.` });
}

function handleFriendResponse(responderId, requesterId, accepted) {
	const responder = getUser(responderId);
	const requester = getUser(requesterId);

	responder.incoming = responder.incoming.filter((id) => id !== requesterId);
	requester.outgoing = requester.outgoing.filter((id) => id !== responderId);

	if (accepted) {
		if (!responder.friends.includes(requesterId)) responder.friends.push(requesterId);
		if (!requester.friends.includes(responderId)) requester.friends.push(responderId);
	}
	markDirty();

	send(requesterId, { type: "friend_response_incoming", responderId, responderUsername: responder.username, accepted });
}

function handleDirectMessage(senderId, recipientId, content) {
	const sender = getUser(senderId);
	if (!sender.friends.includes(recipientId)) {
		send(senderId, { type: "error", message: "You can only message friends." });
		return;
	}
	if (!content || !content.trim()) return;
	const trimmed = content.slice(0, 256);
	const sentAtMillis = Date.now();

	const outgoing = { type: "direct_message", senderId, recipientId, senderUsername: sender.username, content: trimmed, sentAtMillis };
	send(senderId, outgoing);
	send(recipientId, outgoing);

	// Keep a little history so a reconnecting client can catch up later.
	appendMessageHistory(senderId, recipientId, { from: senderId, content: trimmed, sentAtMillis });
	appendMessageHistory(recipientId, senderId, { from: senderId, content: trimmed, sentAtMillis });
	markDirty();
}

function appendMessageHistory(ownerId, otherId, entry) {
	const owner = getUser(ownerId);
	if (!owner.messages[otherId]) owner.messages[otherId] = [];
	owner.messages[otherId].push(entry);
	if (owner.messages[otherId].length > 200) owner.messages[otherId].shift();
}

httpServer.listen(PORT, () => {
	console.log(`Nova Social backend listening on port ${PORT}`);
});
