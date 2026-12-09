const crypto = require('crypto');
const { RATE_LIMIT, LIMITS } = require('./config');

class RoomManager {
  constructor() {
    // In-memory data structures:
    // rooms: roomId -> { id, name, creatorSocketId, createdAt, isPublic, hasPassphrase, publicKey, users: Map, messages: Array, activeCall: Object }
    this.rooms = new Map();
    // userSessions: socketId -> { socketId, username, rooms: Set<roomId>, rateLimiter: { timestamps: [] } }
    this.userSessions = new Map();
    // usernameIndex: lowerUsername -> Set<socketId> for O(1) lookup (DMs & ECDH key lookup)
    this.usernameIndex = new Map();
    // disconnectTimers: `${roomId}:${username}` -> setTimeout handle (2-minute grace period)
    this.disconnectTimers = new Map();
  }

  _unindexSession(session) {
    if (!session || !session.indexedUsername) return;
    const set = this.usernameIndex.get(session.indexedUsername);
    if (set) {
      set.delete(session.socketId);
      if (set.size === 0) {
        this.usernameIndex.delete(session.indexedUsername);
      }
    }
    session.indexedUsername = null;
  }

  _indexSessionUsername(session, username) {
    if (!session) return;
    const normalized = typeof username === 'string' && username !== 'Anonymous User'
      ? username.trim().toLowerCase()
      : '';
    if (session.indexedUsername === normalized) return;
    this._unindexSession(session);
    if (!normalized) return;
    let set = this.usernameIndex.get(normalized);
    if (!set) {
      set = new Set();
      this.usernameIndex.set(normalized, set);
    }
    set.add(session.socketId);
    session.indexedUsername = normalized;
  }

  /** Return all active socketIds currently registered for a username in O(1). */
  getSocketIdsByUsername(username) {
    if (!username || typeof username !== 'string') return [];
    const set = this.usernameIndex.get(username.trim().toLowerCase());
    return set ? Array.from(set) : [];
  }

  /**
   * Generate an 8-character unique alphanumeric room ID
   */
  generateRoomId() {
    let id;
    do {
      id = crypto.randomBytes(4).toString('hex');
    } while (this.rooms.has(id));
    return id;
  }

  /**
   * Register or update a user's global session on socket connection
   */
  registerUserSession(socketId, username, ecdhPubKey = null) {
    let session = this.userSessions.get(socketId);
    const now = Date.now();
    const safeEcdhPub = typeof ecdhPubKey === 'string' && ecdhPubKey.length > 0 && ecdhPubKey.length <= 128
      ? ecdhPubKey.trim()
      : null;

    if (!session) {
      session = {
        socketId,
        username: username || 'Anonymous User',
        hasSetUsername: Boolean(username && username !== 'Anonymous User'),
        ecdhPubKey: safeEcdhPub,
        rooms: new Set(),
        rateLimiter: { timestamps: [] },
        indexedUsername: null,
        createdAt: now,
        lastActivityAt: now
      };
      this.userSessions.set(socketId, session);
      this._indexSessionUsername(session, session.username);
    } else {
      if (username) {
        session.username = username;
        if (username !== 'Anonymous User') {
          session.hasSetUsername = true;
        }
        this._indexSessionUsername(session, username);
      }
      if (safeEcdhPub) {
        session.ecdhPubKey = safeEcdhPub;
      }
      session.lastActivityAt = now;
    }
    return session;
  }

  /**
   * Look up an active user's ephemeral X25519 ECDH public key in RAM.
   */
  getUserEcdhPublicKey(targetIdentifier) {
    if (!targetIdentifier || typeof targetIdentifier !== 'string') return null;
    const trimmed = targetIdentifier.trim();
    const lower = trimmed.toLowerCase();

    const bySocket = this.userSessions.get(trimmed);
    if (bySocket && bySocket.ecdhPubKey) {
      return {
        socketId: bySocket.socketId,
        username: bySocket.username,
        ecdhPubKey: bySocket.ecdhPubKey
      };
    }

    const matchingSockets = this.usernameIndex.get(lower);
    if (matchingSockets) {
      for (const sId of matchingSockets) {
        const sess = this.userSessions.get(sId);
        if (sess && sess.ecdhPubKey) {
          return {
            socketId: sess.socketId,
            username: sess.username,
            ecdhPubKey: sess.ecdhPubKey
          };
        }
      }
    }
    return null;
  }

  /**
   * Refresh user session activity timestamp
   */
  touchSession(socketId) {
    const session = this.userSessions.get(socketId);
    if (session) {
      session.lastActivityAt = Date.now();
    }
    return session;
  }

  /**
   * Explicitly terminate a user session (e.g., 30-min inactivity expiration or logout)
   */
  logoutSession(socketId) {
    const session = this.userSessions.get(socketId);
    if (!session) {
      return { success: true, affectedRooms: [] };
    }

    const roomIds = Array.from(session.rooms || []);
    const affectedRooms = [];
    for (const roomId of roomIds) {
      const leaveRes = this.leaveRoom({ roomId, socketId, isExplicit: true });
      if (leaveRes && !leaveRes.notInRoom) {
        affectedRooms.push(leaveRes);
      }
    }

    this._unindexSession(session);
    this.userSessions.delete(socketId);
    return {
      success: true,
      username: session.username,
      affectedRooms
    };
  }

  /**
   * Prune idle sessions exceeding inactivity timeout (default 30 minutes)
   */
  pruneIdleSessions(timeoutMs = LIMITS.INACTIVITY_TIMEOUT_MS) {
    const now = Date.now();
    const expired = [];
    for (const [socketId, session] of this.userSessions.entries()) {
      const lastActive = session.lastActivityAt || session.createdAt || now;
      if (now - lastActive >= timeoutMs) {
        const logoutRes = this.logoutSession(socketId);
        expired.push({
          socketId,
          username: logoutRes.username,
          affectedRooms: logoutRes.affectedRooms
        });
      }
    }
    return expired;
  }

  /**
   * Get user session
   */
  getUserSession(socketId) {
    return this.userSessions.get(socketId);
  }

  /**
   * Set or update username for a socket
   */
  setUsername(socketId, username, ecdhPubKey = null) {
    const trimmed = (username || '').trim();
    if (trimmed.length < LIMITS.MIN_USERNAME_LENGTH || trimmed.length > LIMITS.MAX_USERNAME_LENGTH) {
      return {
        error: 'INVALID_USERNAME',
        message: `Username must be between ${LIMITS.MIN_USERNAME_LENGTH} and ${LIMITS.MAX_USERNAME_LENGTH} characters.`
      };
    }
    const session = this.registerUserSession(socketId, trimmed, ecdhPubKey);
    session.username = trimmed;
    session.hasSetUsername = true;
    session.lastActivityAt = Date.now();
    this._indexSessionUsername(session, trimmed);
    return { success: true, username: trimmed, ecdhPubKey: session.ecdhPubKey || null };
  }

  /**
   * Create a new chat room
   */
  createRoom({ name, emoji = '💬', isPublic = true, creatorSocketId, username, hasPassphrase = false, publicKey = null }) {
    const session = this.registerUserSession(creatorSocketId, username);
    const trimmedName = (name || '').trim().slice(0, LIMITS.MAX_ROOM_NAME_LENGTH) || 'Chat Room';
    const roomId = this.generateRoomId();

    const room = {
      id: roomId,
      name: trimmedName,
      emoji: emoji || '💬',
      creatorSocketId,
      createdAt: Date.now(),
      isPublic: Boolean(isPublic),
      hasPassphrase: Boolean(hasPassphrase),
      publicKey: isPublic && !hasPassphrase ? publicKey : null,
      users: new Map(),
      messages: [], // strictly stores encrypted payloads (ciphertext + iv)
      activeCall: null, // active WebRTC group call in RAM
      invites: new Map() // token -> { token, createdBySocketId, createdByUsername, createdAt, isUsed, usedBy, usedAt, isRevoked }
    };

    // Creator is the first user and admin
    const userObj = {
      socketId: creatorSocketId,
      username: session.username,
      ecdhPubKey: session.ecdhPubKey || null,
      isAdmin: true,
      joinedAt: Date.now()
    };

    room.users.set(creatorSocketId, userObj);
    session.rooms.add(roomId);
    this.rooms.set(roomId, room);

    return {
      success: true,
      room: this.formatRoomInfo(room),
      user: userObj
    };
  }

  /**
   * Join an existing room (or auto-create ephemeral 1-on-1 Direct Message room)
   */
  joinRoom({ roomId, socketId, username, inviteToken = null, isDirect = false, targetUser = null }) {
    let room = this.rooms.get(roomId);
    if (!room) {
      if (isDirect || (roomId && roomId.startsWith('dm-'))) {
        // Auto-create ephemeral 1-on-1 private Direct Message room
        room = {
          id: roomId,
          name: targetUser ? `@${targetUser}` : 'Direct Chat',
          isPublic: false,
          isDirect: true,
          targetUser: targetUser || null,
          participants: new Set([username ? username.trim().toLowerCase() : '', targetUser ? targetUser.trim().toLowerCase() : ''].filter(Boolean)),
          creatorSocketId: socketId,
          createdAt: Date.now(),
          hasPassphrase: false,
          publicKey: null,
          users: new Map(),
          messages: [],
          activeCall: null,
          invites: new Map()
        };
        this.rooms.set(roomId, room);
      } else {
        return { error: 'ROOM_NOT_FOUND', message: 'Room not found or may have expired.' };
      }
    } else if (room.isDirect) {
      if (!room.participants) room.participants = new Set();
      if (username) room.participants.add(username.trim().toLowerCase());
      if (targetUser) room.participants.add(targetUser.trim().toLowerCase());
    }

    const session = this.registerUserSession(socketId, username);
    const chosenUsername = (username || session.username || '').trim();

    if (chosenUsername.length < LIMITS.MIN_USERNAME_LENGTH || chosenUsername.length > LIMITS.MAX_USERNAME_LENGTH) {
      return {
        error: 'INVALID_USERNAME',
        message: `Username must be between ${LIMITS.MIN_USERNAME_LENGTH} and ${LIMITS.MAX_USERNAME_LENGTH} characters.`
      };
    }

    const isAlreadyMember = room.users.has(socketId);
    const existingUser = room.users.get(socketId);

    // Check if user with same username was already in this room (reconnection, refresh or session resumption)
    let existingUserByUsername = null;
    let oldSocketId = null;
    for (const [sId, u] of room.users.entries()) {
      if (u.username.toLowerCase() === chosenUsername.toLowerCase()) {
        existingUserByUsername = u;
        oldSocketId = sId;
        break;
      }
    }

    if (existingUserByUsername) {
      // User is resuming session or reconnecting!
      const timerKey = `${roomId}:${chosenUsername.toLowerCase()}`;
      if (this.disconnectTimers.has(timerKey)) {
        clearTimeout(this.disconnectTimers.get(timerKey));
        this.disconnectTimers.delete(timerKey);
      }

      if (oldSocketId !== socketId) {
        room.users.delete(oldSocketId);
        existingUserByUsername.socketId = socketId;
        existingUserByUsername.isOnline = true;
        existingUserByUsername.disconnectedAt = null;
        if (session.ecdhPubKey) existingUserByUsername.ecdhPubKey = session.ecdhPubKey;
        room.users.set(socketId, existingUserByUsername);

        if (room.creatorSocketId === oldSocketId) {
          room.creatorSocketId = socketId;
        }
      } else {
        existingUserByUsername.isOnline = true;
        existingUserByUsername.disconnectedAt = null;
        if (session.ecdhPubKey) existingUserByUsername.ecdhPubKey = session.ecdhPubKey;
      }

      // If user is alone in the room or in direct chat, ensure admin privileges
      if (room.users.size <= 1 || room.isDirect) {
        existingUserByUsername.isAdmin = true;
        room.creatorSocketId = socketId;
      }

      session.username = chosenUsername;
      session.rooms.add(roomId);
      this._indexSessionUsername(session, chosenUsername);

      return {
        success: true,
        isNewJoin: false,
        room: this.formatRoomInfo(room),
        user: existingUserByUsername,
        users: Array.from(room.users.values()),
        recentMessages: room.messages
      };
    }

    // Private Group Security Check:
    // Only the creator or existing members can enter without a one-time invite token.
    // New members joining a private group MUST provide a valid, unused one-time invite token.
    // Note: Direct Messages (1-on-1 private rooms) do not require group invite tokens.
    if (!isAlreadyMember && !room.isPublic && !room.isDirect) {
      const isCreator = room.creatorSocketId === socketId || room.users.size === 0;
      if (!isCreator) {
        if (!inviteToken) {
          return {
            error: 'INVITE_REQUIRED',
            message: 'This private group requires a valid one-time invite link from the administrator.'
          };
        }

        if (!room.invites) {
          room.invites = new Map();
        }

        const invite = room.invites.get(inviteToken);
        if (!invite || invite.isRevoked) {
          return {
            error: 'INVALID_INVITE',
            message: 'This invite link is invalid or has been revoked by the administrator.'
          };
        }

        if (invite.isUsed) {
          const usedByName = invite.usedBy?.username || 'another user';
          return {
            error: 'INVITE_ALREADY_USED',
            message: `This invite link has already been used by "${usedByName}". Invite links in private groups are strictly single-use.`
          };
        }

        // Consume the single-use invite token immediately
        invite.isUsed = true;
        invite.usedBy = {
          socketId,
          username: chosenUsername
        };
        invite.usedAt = Date.now();
      }
    }

    // Check if username is already taken by ANOTHER user in this room (case-insensitive)
    const lowerChosen = chosenUsername.toLowerCase();
    for (const [sId, existingU] of room.users.entries()) {
      if (sId !== socketId && existingU.username.toLowerCase() === lowerChosen) {
        if (room.isPublic) {
          // In public rooms, never block entry! Auto-disambiguate username in O(N) using a Set
          const existingNames = new Set();
          for (const u of room.users.values()) {
            existingNames.add(u.username.toLowerCase());
          }
          let counter = 2;
          while (existingNames.has(`${lowerChosen}_${counter}`)) {
            counter++;
          }
          chosenUsername = `${chosenUsername}_${counter}`;
          break;
        } else {
          return {
            error: 'USERNAME_TAKEN',
            message: `Username "${chosenUsername}" is already taken in this room.`
          };
        }
      }
    }

    session.username = chosenUsername;
    this._indexSessionUsername(session, chosenUsername);
    const isFirstUser = room.users.size === 0;
    const isDirectChat = Boolean(room.isDirect);
    const isAdmin = isFirstUser || isDirectChat || room.creatorSocketId === socketId || Boolean(existingUser?.isAdmin);

    const userObj = {
      socketId,
      username: chosenUsername,
      ecdhPubKey: session.ecdhPubKey || null,
      isAdmin,
      joinedAt: existingUser ? existingUser.joinedAt : Date.now(),
      joinedViaInviteToken: inviteToken || null
    };

    room.users.set(socketId, userObj);
    session.rooms.add(roomId);

    // If user is alone in the room or in direct chat, strictly maintain admin rights
    if (room.users.size <= 1 || isDirectChat) {
      userObj.isAdmin = true;
      room.creatorSocketId = socketId;
    }

    return {
      success: true,
      isNewJoin: !isAlreadyMember,
      room: this.formatRoomInfo(room),
      user: userObj,
      users: Array.from(room.users.values()),
      recentMessages: room.messages // In-memory encrypted messages only
    };
  }

  /**
   * Leave a specific room
   */
  leaveRoom({ roomId, socketId, isExplicit = false }) {
    const room = this.rooms.get(roomId);
    if (!room) return { notFound: true };

    const leavingUser = room.users.get(socketId);
    if (!leavingUser) return { notInRoom: true };

    const timerKey = `${roomId}:${leavingUser.username.toLowerCase()}`;
    if (this.disconnectTimers.has(timerKey)) {
      clearTimeout(this.disconnectTimers.get(timerKey));
      this.disconnectTimers.delete(timerKey);
    }

    // Check if user is in an active call in this room
    let callUpdate = null;
    if (room.activeCall && room.activeCall.participants.has(socketId)) {
      callUpdate = this.leaveCall({ roomId, socketId });
    }

    room.users.delete(socketId);

    const session = this.userSessions.get(socketId);
    if (session) {
      session.rooms.delete(roomId);
    }

    let newAdmin = null;

    // If room is now empty, wipe all messages & call state and delete the room permanently
    if (room.users.size === 0) {
      room.messages = [];
      room.activeCall = null;
      this.rooms.delete(roomId);
      return {
        success: true,
        roomDeleted: true,
        roomId,
        leavingUser,
        callUpdate
      };
    }

    // If the leaving user was admin or only 1 member remains, ensure admin is assigned
    if (leavingUser.isAdmin || room.creatorSocketId === socketId || room.users.size === 1) {
      let oldestUser = null;
      for (const u of room.users.values()) {
        if (!oldestUser || u.joinedAt < oldestUser.joinedAt) {
          oldestUser = u;
        }
      }
      if (oldestUser) {
        oldestUser.isAdmin = true;
        room.creatorSocketId = oldestUser.socketId;
        newAdmin = oldestUser;
      }
    }

    return {
      success: true,
      roomId,
      leavingUser,
      newAdmin,
      callUpdate,
      remainingUsers: Array.from(room.users.values())
    };
  }

  /**
   * Kick a user from a room (Admin only)
   */
  kickUser({ roomId, requesterSocketId, targetSocketId }) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { error: 'ROOM_NOT_FOUND', message: 'Room not found.' };
    }

    const requester = room.users.get(requesterSocketId);
    const isCreator = room.creatorSocketId === requesterSocketId;
    const isAdmin = isCreator || (requester && requester.isAdmin);

    if (!isAdmin) {
      return { error: 'FORBIDDEN', message: 'Only room administrators can remove members.' };
    }

    if (requesterSocketId === targetSocketId) {
      return { error: 'INVALID_TARGET', message: 'You cannot kick yourself; please use Leave Room instead.' };
    }

    const targetUser = room.users.get(targetSocketId);
    if (!targetUser) {
      return { error: 'USER_NOT_IN_ROOM', message: 'Target user is not currently in this room.' };
    }

    // Remove target from room
    room.users.delete(targetSocketId);
    const targetSession = this.userSessions.get(targetSocketId);
    if (targetSession) {
      targetSession.rooms.delete(roomId);
    }

    // If target was in active call, remove them
    let callUpdate = null;
    if (room.activeCall && room.activeCall.participants.has(targetSocketId)) {
      callUpdate = this.leaveCall({ roomId, socketId: targetSocketId });
    }

    return {
      success: true,
      roomId,
      kickedUser: targetUser,
      remainingUsers: Array.from(room.users.values()),
      callUpdate
    };
  }

  /**
   * Delete / Destroy an entire room permanently (Admin only)
   */
  deleteRoom({ roomId, requesterSocketId }) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { error: 'ROOM_NOT_FOUND', message: 'Room not found.' };
    }

    const requester = room.users.get(requesterSocketId);
    const isCreator = room.creatorSocketId === requesterSocketId;
    const isAdmin = isCreator || (requester && requester.isAdmin);

    if (!isAdmin) {
      return { error: 'FORBIDDEN', message: 'Only room administrators can delete this room.' };
    }

    const roomName = room.name;
    const memberSocketIds = Array.from(room.users.keys());

    // Remove room from user sessions
    for (const sId of memberSocketIds) {
      const session = this.userSessions.get(sId);
      if (session) {
        session.rooms.delete(roomId);
      }
    }

    // Wipe from volatile RAM
    room.users.clear();
    room.messages = [];
    room.activeCall = null;
    if (room.invites) {
      room.invites.clear();
    }
    this.rooms.delete(roomId);

    return {
      success: true,
      roomId,
      roomName,
      memberSocketIds
    };
  }

  /**
   * Generate a one-time invite token for a private group (Admin only)
   */
  generateInvite({ roomId, requesterSocketId }) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { error: 'ROOM_NOT_FOUND', message: 'Room not found.' };
    }

    const requester = room.users.get(requesterSocketId);
    const isAdmin = room.creatorSocketId === requesterSocketId || Boolean(requester?.isAdmin);

    if (!room.isPublic && !isAdmin) {
      return {
        error: 'FORBIDDEN',
        message: 'Only room administrators can generate invite links for private groups.'
      };
    }

    if (!room.invites) {
      room.invites = new Map();
    }

    const token = crypto.randomBytes(10).toString('hex');
    const inviteObj = {
      token,
      createdBySocketId: requesterSocketId,
      createdByUsername: requester?.username || 'Admin',
      createdAt: Date.now(),
      isUsed: false,
      usedBy: null,
      usedAt: null,
      isRevoked: false
    };

    room.invites.set(token, inviteObj);

    return {
      success: true,
      token,
      invite: {
        token: inviteObj.token,
        createdAt: inviteObj.createdAt,
        createdByUsername: inviteObj.createdByUsername,
        isUsed: inviteObj.isUsed,
        isRevoked: inviteObj.isRevoked
      }
    };
  }

  /**
   * Get invite links audit report (Admin only for private groups)
   */
  getInviteReport({ roomId, requesterSocketId }) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { error: 'ROOM_NOT_FOUND', message: 'Room not found.' };
    }

    const requester = room.users.get(requesterSocketId);
    const isAdmin = room.creatorSocketId === requesterSocketId || Boolean(requester?.isAdmin);

    if (!room.isPublic && !isAdmin) {
      return {
        error: 'FORBIDDEN',
        message: 'Only room administrators can view the invite links report.'
      };
    }

    if (!room.invites) {
      room.invites = new Map();
    }

    const invitesList = Array.from(room.invites.values())
      .map((inv) => ({
        token: inv.token,
        createdAt: inv.createdAt,
        createdByUsername: inv.createdByUsername,
        isUsed: inv.isUsed,
        usedBy: inv.usedBy ? { username: inv.usedBy.username } : null,
        usedAt: inv.usedAt,
        isRevoked: inv.isRevoked
      }))
      .sort((a, b) => b.createdAt - a.createdAt);

    return {
      success: true,
      roomId,
      invites: invitesList
    };
  }

  /**
   * Revoke an active invite link (Admin only)
   */
  revokeInvite({ roomId, requesterSocketId, token }) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { error: 'ROOM_NOT_FOUND', message: 'Room not found.' };
    }

    const requester = room.users.get(requesterSocketId);
    const isAdmin = room.creatorSocketId === requesterSocketId || Boolean(requester?.isAdmin);

    if (!isAdmin) {
      return {
        error: 'FORBIDDEN',
        message: 'Only room administrators can revoke invite links.'
      };
    }

    if (!room.invites) {
      room.invites = new Map();
    }

    const invite = room.invites.get(token);
    if (!invite) {
      return { error: 'INVITE_NOT_FOUND', message: 'Invite link not found.' };
    }

    invite.isRevoked = true;

    return {
      success: true,
      token
    };
  }

  /**
   * Handle socket disconnection with a 2-minute grace period to survive page refreshes and network drops
   */
  handleDisconnect(socketId, onGraceExpired) {
    const session = this.userSessions.get(socketId);
    if (!session) return [];

    const affectedRooms = [];
    for (const roomId of session.rooms) {
      const room = this.rooms.get(roomId);
      if (!room) continue;

      const user = room.users.get(socketId);
      if (!user) continue;

      user.isOnline = false;
      user.disconnectedAt = Date.now();

      // If user was in an active call, disconnect from call immediately
      if (room.activeCall && room.activeCall.participants.has(socketId)) {
        const callUpdate = this.leaveCall({ roomId, socketId });
        affectedRooms.push({ roomId, callUpdate, socketId });
      }

      // Schedule a 30-minute disconnect grace period (matching session inactivity limit)
      const timerKey = `${roomId}:${user.username.toLowerCase()}`;
      if (this.disconnectTimers.has(timerKey)) {
        clearTimeout(this.disconnectTimers.get(timerKey));
      }

      const timer = setTimeout(() => {
        this.disconnectTimers.delete(timerKey);
        // If user is still offline after 30 minutes of inactivity, permanently clean up
        const currUser = room.users.get(user.socketId);
        if (currUser && !currUser.isOnline) {
          const res = this.leaveRoom({ roomId, socketId: user.socketId, isExplicit: true });
          if (typeof onGraceExpired === 'function') {
            onGraceExpired(res);
          }
        }
      }, LIMITS.INACTIVITY_TIMEOUT_MS); // 30 minutes
      if (timer.unref) timer.unref();

      this.disconnectTimers.set(timerKey, timer);
    }

    this._unindexSession(session);
    this.userSessions.delete(socketId);
    return affectedRooms;
  }

  /**
   * Add encrypted message to room buffer (strictly ciphertext)
   */
  addEncryptedMessage({ roomId, socketId, messagePayload }) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { error: 'ROOM_NOT_FOUND', message: 'Room does not exist.' };
    }

    let user = room.users.get(socketId);
    if (!user) {
      const session = this.userSessions.get(socketId);
      const sessionUser = session?.username;
      // If direct room, allow either participant to send messages even before explicit join finishes
      if (session && (room.isDirect || (roomId && roomId.startsWith('dm-')))) {
        user = {
          socketId,
          username: sessionUser || 'User',
          isAdmin: false,
          joinedAt: Date.now()
        };
        room.users.set(socketId, user);
        session.rooms.add(roomId);
        if (!room.participants) room.participants = new Set();
        if (sessionUser) room.participants.add(sessionUser.trim().toLowerCase());
      } else {
        return { error: 'NOT_A_MEMBER', message: 'You are not a member of this room.' };
      }
    }

    // Rate Limiting check + activity refresh
    const session = this.userSessions.get(socketId);
    const now = Date.now();
    if (session) {
      session.lastActivityAt = now;
      const windowStart = now - RATE_LIMIT.WINDOW_MS;
      const timestamps = session.rateLimiter.timestamps;
      while (timestamps.length > 0 && timestamps[0] <= windowStart) {
        timestamps.shift();
      }
      if (timestamps.length >= RATE_LIMIT.MAX_MESSAGES) {
        const retryAfterMs = Math.max(250, timestamps[0] + RATE_LIMIT.WINDOW_MS - now);
        return {
          error: 'RATE_LIMITED',
          retryAfterMs,
          message: 'Anti-spam: Message rate limit exceeded (max 5 msgs / 3s). Please wait a few seconds before sending again.'
        };
      }
      timestamps.push(now);
    }

    // Validate payload envelope
    const { id, iv, ciphertext, clientTimestamp, senderEcdhPubKey, recipientEcdhPubKey, cryptoVersion } = messagePayload || {};
    if (!id || typeof id !== 'string' || !iv || typeof iv !== 'string' || !ciphertext || typeof ciphertext !== 'string') {
      return { error: 'INVALID_PAYLOAD', message: 'Invalid encrypted payload format.' };
    }

    // Check payload size
    const payloadSize = Buffer.byteLength(ciphertext, 'utf8') + Buffer.byteLength(iv, 'utf8');
    if (payloadSize > LIMITS.MAX_MESSAGE_PAYLOAD_BYTES) {
      return { error: 'PAYLOAD_TOO_LARGE', message: 'Message payload exceeds maximum allowed size.' };
    }

    const safePubField = (val) => (typeof val === 'string' && val.length <= 128 ? val : undefined);

    const messageEnvelope = {
      id,
      roomId,
      sender: user.username,
      senderSocketId: socketId,
      iv,
      ciphertext,
      ...(safePubField(senderEcdhPubKey) ? { senderEcdhPubKey: safePubField(senderEcdhPubKey) } : {}),
      ...(safePubField(recipientEcdhPubKey) ? { recipientEcdhPubKey: safePubField(recipientEcdhPubKey) } : {}),
      ...(safePubField(cryptoVersion) ? { cryptoVersion: safePubField(cryptoVersion) } : {}),
      timestamp: clientTimestamp || now
    };

    // In-memory ring buffer (only ciphertext, no keys, no plaintext)
    room.messages.push(messageEnvelope);
    if (room.messages.length > LIMITS.MAX_RECENT_MESSAGES_PER_ROOM) {
      room.messages.shift();
    }

    return {
      success: true,
      messageEnvelope
    };
  }

  /**
   * Delete a message from a room.
   * STRICT SECURITY: Only the author of the message can delete their own message.
   */
  deleteMessage({ roomId, socketId, messageId }) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { error: 'ROOM_NOT_FOUND', message: 'Room does not exist.' };
    }

    let user = room.users.get(socketId);
    if (!user) {
      const session = this.userSessions.get(socketId);
      const sessionUser = session?.username;
      // If direct room, allow either participant to send messages even before explicit join finishes
      if (session && (room.isDirect || (roomId && roomId.startsWith('dm-')))) {
        user = {
          socketId,
          username: sessionUser || 'User',
          isAdmin: false,
          joinedAt: Date.now()
        };
        room.users.set(socketId, user);
        session.rooms.add(roomId);
        if (!room.participants) room.participants = new Set();
        if (sessionUser) room.participants.add(sessionUser.trim().toLowerCase());
      } else {
        return { error: 'NOT_A_MEMBER', message: 'You are not a member of this room.' };
      }
    }

    const msgIndex = room.messages.findIndex((m) => m.id === messageId);
    if (msgIndex === -1) {
      return { error: 'MESSAGE_NOT_FOUND', message: 'Message not found or already deleted.' };
    }

    const targetMsg = room.messages[msgIndex];

    // Check ownership: strictly only the author can delete their message
    const isAuthor =
      (targetMsg.senderSocketId && targetMsg.senderSocketId === socketId) ||
      (targetMsg.sender && targetMsg.sender.toLowerCase() === user.username.toLowerCase());

    if (!isAuthor) {
      return {
        error: 'FORBIDDEN',
        message: 'You can only delete your own messages.'
      };
    }

    // Remove from in-memory room messages
    room.messages.splice(msgIndex, 1);

    return {
      success: true,
      roomId,
      messageId
    };
  }

  /**
   * Edit an existing encrypted message in a room.
   * STRICT SECURITY: Only the author of the message can edit their own message.
   */
  editMessage({ roomId, socketId, messageId, payload }) {
    const room = this.rooms.get(roomId);
    if (!room) {
      return { error: 'ROOM_NOT_FOUND', message: 'Room does not exist.' };
    }

    const user = room.users.get(socketId) || this.getUserSession(socketId);
    const msgIndex = room.messages.findIndex((m) => m.id === messageId);
    if (msgIndex === -1) {
      return { error: 'MESSAGE_NOT_FOUND', message: 'Message not found.' };
    }

    const targetMsg = room.messages[msgIndex];
    const isAuthor =
      (targetMsg.senderSocketId && targetMsg.senderSocketId === socketId) ||
      (targetMsg.sender && user?.username && targetMsg.sender.toLowerCase() === user.username.toLowerCase());

    if (!isAuthor) {
      return {
        error: 'FORBIDDEN',
        message: 'You can only edit your own messages.'
      };
    }

    // Validate ciphertext and iv in payload
    if (!payload?.ciphertext || !payload?.iv) {
      return { error: 'INVALID_PAYLOAD', message: 'Invalid edit payload.' };
    }

    targetMsg.ciphertext = payload.ciphertext;
    targetMsg.iv = payload.iv;
    targetMsg.isEdited = true;
    targetMsg.editedAt = Date.now();

    return {
      success: true,
      roomId,
      messageId,
      messageEnvelope: targetMsg
    };
  }

  /**
   * Get list of public rooms for discovery lobby and monitoring
   */
  getPublicRooms() {
    const publicRooms = [];
    for (const room of this.rooms.values()) {
      if (room.isPublic) {
        publicRooms.push({
          id: room.id,
          name: room.name,
          emoji: room.emoji || '💬',
          userCount: room.users.size,
          createdAt: room.createdAt,
          hasPassphrase: Boolean(room.hasPassphrase),
          publicKey: room.publicKey,
          activeCall: this.formatCallInfo(room.activeCall)
        });
      }
    }
    // Sort by userCount descending, then newer first
    return publicRooms.sort((a, b) => b.userCount - a.userCount || b.createdAt - a.createdAt);
  }

  /**
   * Get detailed real-time monitoring stats for all active rooms in RAM
   */
  getMonitoringStats() {
    const mem = process.memoryUsage();
    const roomsList = [];
    for (const room of this.rooms.values()) {
      roomsList.push({
        id: room.id,
        name: room.name,
        isPublic: room.isPublic,
        hasPassphrase: Boolean(room.hasPassphrase),
        publicKey: room.publicKey,
        userCount: room.users.size,
        createdAt: room.createdAt,
        messageCount: room.messages.length,
        hasActiveCall: Boolean(room.activeCall),
        callParticipantCount: room.activeCall ? room.activeCall.participants.size : 0,
        isVideoCall: room.activeCall ? room.activeCall.isVideo : false
      });
    }

    return {
      status: 'online',
      storage: 'Strictly In-Memory (Zero Database)',
      uptimeSeconds: Math.floor(process.uptime()),
      totalActiveRooms: this.rooms.size,
      totalConnectedUsers: this.userSessions.size,
      memory: {
        rssMB: Math.round(mem.rss / 1024 / 1024),
        heapUsedMB: Math.round(mem.heapUsed / 1024 / 1024)
      },
      rooms: roomsList.sort((a, b) => b.userCount - a.userCount || b.createdAt - a.createdAt)
    };
  }

  /**
   * Get formatted room info
   */
  formatRoomInfo(room) {
    if (!room) return null;
    return {
      id: room.id,
      name: room.name,
      emoji: room.emoji || '💬',
      isPublic: room.isPublic,
      isDirect: Boolean(room.isDirect),
      targetUser: room.targetUser || null,
      hasPassphrase: Boolean(room.hasPassphrase),
      publicKey: room.publicKey,
      userCount: room.users.size,
      createdAt: room.createdAt,
      creatorSocketId: room.creatorSocketId,
      activeCall: this.formatCallInfo(room.activeCall)
    };
  }

  /**
   * Join an active WebRTC Call (supports group rooms and ephemeral 1-on-1 direct rooms)
   */
  joinCall({ roomId, socketId, username, isVideo = false }) {
    let room = this.rooms.get(roomId);
    if (!room) {
      if (roomId && (roomId.startsWith('dm-') || roomId.includes('-'))) {
        // Auto-create ephemeral direct room structure if starting call directly in DM
        const parts = roomId.startsWith('dm-') ? roomId.slice(3).split('-') : [];
        room = {
          id: roomId,
          name: 'Direct Chat',
          isPublic: false,
          isDirect: true,
          targetUser: null,
          participants: new Set(parts.map((p) => p.toLowerCase())),
          creatorSocketId: socketId,
          createdAt: Date.now(),
          hasPassphrase: false,
          publicKey: null,
          users: new Map(),
          messages: [],
          activeCall: null,
          invites: new Map()
        };
        this.rooms.set(roomId, room);
      } else {
        return { error: 'ROOM_NOT_FOUND', message: 'Room not found.' };
      }
    }

    const session = this.getUserSession(socketId);
    const resolvedUsername = username || session?.username || 'User';

    // Ensure user session tracks this room
    if (session) {
      session.rooms.add(roomId);
    }
    if (!room.users.has(socketId)) {
      room.users.set(socketId, {
        socketId,
        username: resolvedUsername,
        isAdmin: room.creatorSocketId === socketId,
        joinedAt: Date.now()
      });
    }

    let isNewCall = false;
    if (!room.activeCall) {
      room.activeCall = {
        id: crypto.randomBytes(4).toString('hex'),
        startedAt: Date.now(),
        isVideo: Boolean(isVideo),
        participants: new Map()
      };
      isNewCall = true;
    }

    // Existing participants before adding current socket
    const existingParticipants = Array.from(room.activeCall.participants.values());

    const participant = {
      socketId,
      username: resolvedUsername,
      isMuted: false,
      isVideoOn: Boolean(isVideo),
      isScreenSharing: false,
      joinedAt: Date.now()
    };

    room.activeCall.participants.set(socketId, participant);
    if (isVideo) {
      room.activeCall.isVideo = true;
    }

    return {
      success: true,
      roomId,
      isNewCall,
      participant,
      existingParticipants,
      call: this.formatCallInfo(room.activeCall)
    };
  }

  /**
   * Leave an active WebRTC Call
   */
  leaveCall({ roomId, socketId }) {
    const room = this.rooms.get(roomId);
    if (!room || !room.activeCall) {
      return { notInCall: true, roomId };
    }

    const leftUser = room.activeCall.participants.get(socketId);
    if (!leftUser) {
      return { notInCall: true, roomId };
    }

    room.activeCall.participants.delete(socketId);

    const isDirectCall = room.isDirect || (roomId && roomId.startsWith('dm-'));
    if (room.activeCall.participants.size === 0 || isDirectCall) {
      room.activeCall = null;
      return {
        success: true,
        callEnded: true,
        roomId,
        leftUser
      };
    }

    return {
      success: true,
      callEnded: false,
      roomId,
      leftUser,
      remainingParticipants: Array.from(room.activeCall.participants.values())
    };
  }

  /**
   * Update participant media state (muted, video, screen share)
   */
  updateCallMediaState({ roomId, socketId, mediaState }) {
    const room = this.rooms.get(roomId);
    if (!room || !room.activeCall) {
      return { error: 'CALL_NOT_FOUND' };
    }

    const participant = room.activeCall.participants.get(socketId);
    if (!participant) {
      return { error: 'PARTICIPANT_NOT_FOUND' };
    }

    if (typeof mediaState.isMuted === 'boolean') participant.isMuted = mediaState.isMuted;
    if (typeof mediaState.isVideoOn === 'boolean') participant.isVideoOn = mediaState.isVideoOn;
    if (typeof mediaState.isScreenSharing === 'boolean') participant.isScreenSharing = mediaState.isScreenSharing;

    return {
      success: true,
      roomId,
      participant
    };
  }

  formatCallInfo(activeCall) {
    if (!activeCall) return null;
    return {
      id: activeCall.id,
      startedAt: activeCall.startedAt,
      isVideo: activeCall.isVideo,
      participantCount: activeCall.participants.size,
      participants: Array.from(activeCall.participants.values())
    };
  }

  getRoomUsers(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) return [];
    return Array.from(room.users.values());
  }
}

module.exports = RoomManager;
