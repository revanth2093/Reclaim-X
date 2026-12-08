import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { HttpError } from '../middleware/error.js';

function signToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      campusId: user.campusId,
    },
    env.jwtSecret,
    { expiresIn: '24h' }
  );
}

export async function signupStudent({ email, password, name, campusId }) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail || !password || password.length < 6 || !name) {
    throw new HttpError(400, 'Name, valid email, and password (min 6 chars) are required');
  }

  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    throw new HttpError(409, 'An account with this email already exists');
  }

  const passwordHash = await bcrypt.hash(password, 10);
  // Role is ALWAYS assigned server-side as 'student' on public signup
  const user = await User.create({
    email: normalizedEmail,
    passwordHash,
    name: String(name).trim(),
    role: 'student',
    campusId: campusId || env.campusDefault,
  });

  const token = signToken(user);
  return { user: user.toSafeJSON(), token };
}

export async function loginUser({ email, password }) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  if (!normalizedEmail || !password) {
    throw new HttpError(400, 'Email and password are required');
  }

  const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');
  if (!user) {
    throw new HttpError(401, 'Invalid email or password');
  }

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) {
    throw new HttpError(401, 'Invalid email or password');
  }

  const token = signToken(user);
  return { user: user.toSafeJSON(), token };
}
