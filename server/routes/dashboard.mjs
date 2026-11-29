import express from 'express';
import { DailyTask } from '../models/DailyTask.mjs';
import { LeetCodeProfile } from '../models/LeetCodeProfile.mjs';
import { DailyQuote } from '../models/DailyQuote.mjs';
import { Connection } from '../models/Connection.mjs';
import { Notification } from '../models/Notification.mjs';
import { CommunityPost } from '../models/CommunityPost.mjs';
import { requireAuth } from '../middleware/auth.mjs';

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const [tasks, leetcode, connections, notifications, posts] = await Promise.all([
    DailyTask.find({ userId: req.user._id }).sort({ completed: 1, deadline: 1, createdAt: -1 }).limit(20),
    LeetCodeProfile.findOne({ userId: req.user._id }),
    Connection.find({
      status: 'PENDING',
      recipientId: req.user._id
    }).populate('requesterId', 'name avatarColor academicProfile'),
    Notification.find({ recipientId: req.user._id }).sort({ createdAt: -1 }).limit(8),
    CommunityPost.find({ status: 'ACTIVE' }).sort({ createdAt: -1 }).limit(5).populate('authorId', 'name academicProfile')
  ]);
  const completed = tasks.filter((task) => task.completed).length;
  const overdue = tasks.filter((task) => !task.completed && task.deadline && task.deadline < today).length;
  const upcoming = tasks.filter((task) => !task.completed && task.deadline && task.deadline >= today).slice(0, 5);
  const quotes = await DailyQuote.find({ active: true }).sort({ chapter: 1, verse: 1 });
  let quote = null;
  if (quotes.length) {
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    let hash = 2166136261;
    for (const char of date) {
      hash ^= char.charCodeAt(0);
      hash = Math.imul(hash, 16777619);
    }
    quote = quotes[Math.abs(hash) % quotes.length];
  }
  return res.json({
    greetingName: req.user.name,
    profileCompleted: Boolean(req.user.profileCompleted),
    quote,
    leetcode: leetcode || null,
    tasks: {
      items: tasks,
      completed,
      pending: tasks.length - completed,
      overdue,
      upcoming,
      completionPercentage: tasks.length ? Math.round((completed / tasks.length) * 100) : 0
    },
    connectionRequests: connections,
    notifications,
    communityUpdates: posts
  });
});

export default router;
