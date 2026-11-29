import { Server } from 'socket.io';
import { Conversation } from '../models/Conversation.mjs';
import { Message } from '../models/Message.mjs';
import { Session } from '../models/Session.mjs';
import { UserBlock } from '../models/UserBlock.mjs';
import { createHash } from 'node:crypto';

export function setupSocketIO(httpServer) {
  const allowedOrigins = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    ...(process.env.CLIENT_URL ? [process.env.CLIENT_URL] : [])
  ];
  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!process.env.NODE_ENV || process.env.NODE_ENV === 'development') return callback(null, true);
        if (!origin || allowedOrigins.includes(origin) || origin.endsWith('.vercel.app')) return callback(null, true);
        return callback(new Error('Origin is not allowed'), false);
      },
      credentials: true
    },
    pingTimeout: 30000,
    pingInterval: 10000
  });

  io.use(async (socket, next) => {
    try {
      const cookieHeader = socket.handshake.headers.cookie || '';
      const token = cookieHeader.match(/(?:^|;\s*)vynora_session=([^;]+)/)?.[1];
      if (!token) return next(new Error('Unauthorized socket connection'));
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const session = await Session.findOne({
        tokenHash,
        expiresAt: { $gt: new Date() }
      }).populate('userId');
      const user = session?.userId;

      if (user && !user.isSuspended) {
        socket.user = user;
        return next();
      }
      return next(new Error('Unauthorized socket connection'));
    } catch {
      return next(new Error('Socket authentication error'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.user;
    const userRoom = `user:${user._id}`;
    socket.join(userRoom);
    io.emit('presence:update', { userId: user._id.toString(), online: true });
    console.info(`[Socket.IO] User connected: ${user.name} (${socket.id})`);

    socket.on('mark_read', async ({ conversationId }) => {
      if (!conversationId) return;
      const conv = await Conversation.findById(conversationId);
      if (!conv) return;
      if (!conv.members.some((member) => member.equals(user._id))) return;
      await Message.updateMany(
        { conversationId: conv._id, senderId: { $ne: user._id }, readBy: { $ne: user._id } },
        { $addToSet: { readBy: user._id } }
      );
      socket.to(`conversation:${conv._id}`).emit('messages_read', {
        conversationId: conv._id.toString(),
        userId: user._id.toString()
      });
    });

    // Join conversation room
    socket.on('join_conversation', async ({ conversationId }) => {
      try {
        const conv = await Conversation.findById(conversationId);
        if (!conv) return;
        const isMember = conv.members.some((m) => m.equals(user._id));
        if (isMember) {
          const peerIds = conv.members
            .map((id) => id.toString())
            .filter((id) => id !== user._id.toString());
          if (peerIds.length) {
            const blocked = await UserBlock.findOne({
              $or: [
                { blockerId: user._id, blockedId: { $in: peerIds } },
                { blockedId: user._id, blockerId: { $in: peerIds } }
              ]
            });
            if (blocked) return;
          }
          socket.join(`conversation:${conversationId}`);
        }
      } catch (error) {
        console.error('[Socket.IO] join_conversation error:', error.message);
      }
    });

    // Leave conversation room
    socket.on('leave_conversation', ({ conversationId }) => {
      socket.leave(`conversation:${conversationId}`);
    });

    // Typing indicators
    socket.on('typing_start', ({ conversationId }) => {
      if (user.isSuspended) return;
      socket.to(`conversation:${conversationId}`).emit('user_typing', {
        userId: user._id.toString(),
        name: user.name,
        conversationId
      });
    });

    socket.on('typing_stop', ({ conversationId }) => {
      socket.to(`conversation:${conversationId}`).emit('user_stopped_typing', {
        userId: user._id.toString(),
        conversationId
      });
    });

    // Send real-time message with guaranteed MongoDB persistence
    socket.on('send_message', async ({ conversationId, body, clientKey }, callback) => {
      try {
        if (!conversationId || !body?.trim()) {
          if (callback) callback({ success: false, error: 'Message body cannot be empty' });
          return;
        }

        const conv = await Conversation.findById(conversationId);
        if (!conv) {
          if (callback) callback({ success: false, error: 'Conversation not found' });
          return;
        }

        const isMember = conv.members.some((m) => m.equals(user._id));
        if (!isMember) {
          if (callback) callback({ success: false, error: 'Unauthorized to send message to this conversation' });
          return;
        }
        if (user.isSuspended) {
          if (callback) callback({ success: false, error: 'Account is restricted' });
          return;
        }
        const peerIds = conv.members
          .map((id) => id.toString())
          .filter((id) => id !== user._id.toString());
        if (peerIds.length) {
          const blocked = await UserBlock.findOne({
            $or: [
              { blockerId: user._id, blockedId: { $in: peerIds } },
              { blockedId: user._id, blockerId: { $in: peerIds } }
            ]
          });
          if (blocked) {
            if (callback) callback({ success: false, error: 'Messaging is blocked' });
            return;
          }
        }

        if (clientKey) {
          const duplicate = await Message.findOne({
            conversationId: conv._id,
            senderId: user._id,
            clientKey
          });
          if (duplicate) {
            if (callback) callback({ success: true, message: duplicate, duplicate: true });
            return;
          }
        }

        // 1. Persist message in database
        const message = await Message.create({
          conversationId: conv._id,
          senderId: user._id,
          senderName: user.name,
          body: body.trim(),
          clientKey,
          readBy: [user._id]
        });

        // 2. Update conversation preview and timestamp
        conv.lastMessageAt = new Date();
        conv.lastMessagePreview = body.trim().slice(0, 80);
        await conv.save();

        // 3. Broadcast to all members in conversation room
        const payload = {
          message: message.toObject(),
          conversationId: conv._id.toString()
        };
        io.to(`conversation:${conv._id}`).emit('new_message', payload);

        // 4. Acknowledge success to sender only AFTER persistence
        if (callback) callback({ success: true, message: payload.message });
      } catch (error) {
        console.error('[Socket.IO] send_message persistence error:', error.message);
        if (callback) callback({ success: false, error: 'Failed to deliver message' });
      }
    });

    socket.on('disconnect', () => {
      const remaining = io.sockets.adapter.rooms.get(userRoom);
      io.emit('presence:update', { userId: user._id.toString(), online: Boolean(remaining?.size) });
      console.info(`[Socket.IO] Disconnected: ${user.name}`);
    });
  });

  return io;
}
