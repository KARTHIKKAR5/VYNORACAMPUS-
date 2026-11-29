import express from 'express';
import { DailyTask } from '../models/DailyTask.mjs';
import { requireAuth } from '../middleware/auth.mjs';

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  const now = new Date();
  const tasks = await DailyTask.find({ userId: req.user._id }).sort({ completed: 1, deadline: 1, createdAt: -1 });
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const todaysTasks = tasks.filter((task) => task.deadline
    ? task.deadline >= today && task.deadline < tomorrow
    : task.createdAt >= today && task.createdAt < tomorrow);
  const completed = tasks.filter((task) => task.completed).length;
  const pending = tasks.filter((task) => !task.completed).length;
  const overdue = tasks.filter((task) => !task.completed && task.deadline && task.deadline < today).length;
  const completionPercentage = tasks.length ? Math.round((completed / tasks.length) * 100) : 0;
  return res.json({
    tasks,
    summary: { total: tasks.length, todaysTasks: todaysTasks.length, completed, pending, overdue, completionPercentage }
  });
});

router.post('/', requireAuth, async (req, res) => {
  const { title, description = '', category = 'Other', priority = 'Medium', deadline } = req.body;
  if (!title?.trim()) return res.status(400).json({ error: 'Task title is required.' });
  if (!['DSA', 'LeetCode', 'GATE', 'College academics', 'Projects', 'Internships', 'Placements', 'Personal development', 'Other'].includes(category)) {
    return res.status(400).json({ error: 'Invalid task category.' });
  }
  if (!['Low', 'Medium', 'High'].includes(priority)) return res.status(400).json({ error: 'Invalid task priority.' });
  const task = await DailyTask.create({
    userId: req.user._id,
    title: title.trim(),
    description: String(description).trim(),
    category,
    priority,
    deadline: deadline ? new Date(deadline) : undefined
  });
  return res.status(201).json({ task });
});

router.patch('/:id', requireAuth, async (req, res) => {
  const task = await DailyTask.findOne({ _id: req.params.id, userId: req.user._id });
  if (!task) return res.status(404).json({ error: 'Task not found.' });
  for (const key of ['title', 'description', 'category', 'priority']) {
    if (req.body[key] !== undefined) task[key] = req.body[key];
  }
  if (req.body.deadline !== undefined) task.deadline = req.body.deadline ? new Date(req.body.deadline) : undefined;
  if (req.body.completed !== undefined) {
    task.completed = Boolean(req.body.completed);
    task.completedAt = task.completed ? new Date() : undefined;
  }
  await task.save();
  return res.json({ task });
});

router.post('/:id/reopen', requireAuth, async (req, res) => {
  const task = await DailyTask.findOne({ _id: req.params.id, userId: req.user._id });
  if (!task) return res.status(404).json({ error: 'Task not found.' });
  task.completed = false;
  task.completedAt = undefined;
  await task.save();
  return res.json({ task });
});

router.delete('/:id', requireAuth, async (req, res) => {
  const deleted = await DailyTask.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
  if (!deleted) return res.status(404).json({ error: 'Task not found.' });
  return res.json({ success: true });
});

export default router;
