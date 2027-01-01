import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { Request, Response } from 'express';
import { User } from '../models/User.js';
import { Session } from '../models/Session.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import {
  clearAuthCookie,
  generateCode,
  parseDurationToMs,
  setAuthCookie,
  signToken
} from '../utils/auth.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { changePasswordSchema, loginSchema, registerSchema } from '../validators/schemas.js';

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function getRefreshCookieName(): string {
  return `${env.cookieName}_refresh`;
}

function setRefreshCookie(res: Response, refreshToken: string): void {
  res.cookie(getRefreshCookieName(), refreshToken, {
    httpOnly: true,
    secure: env.nodeEnv === 'production',
    sameSite: 'lax',
    maxAge: REFRESH_TTL_MS,
    path: '/api/auth'
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(getRefreshCookieName(), {
    httpOnly: true,
    secure: env.nodeEnv === 'production',
    sameSite: 'lax',
    path: '/api/auth'
  });
}

async function createSessionAndRespond(req: Request, res: Response, user: InstanceType<typeof User>, statusCode = 200) {
  const sessionId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + parseDurationToMs(env.jwtExpiresIn));
  const refreshToken = crypto.randomBytes(32).toString('hex');
  const refreshExpiresAt = new Date(Date.now() + REFRESH_TTL_MS);

  await Session.create({
    sessionId,
    userId: user._id,
    role: user.role,
    userAgent: req.headers['user-agent'],
    ipAddress: req.ip,
    expiresAt,
    refreshTokenHash: hashRefreshToken(refreshToken),
    refreshExpiresAt
  });

  const token = signToken({
    userId: user._id.toString(),
    role: user.role,
    sessionId
  });

  setAuthCookie(res, token);
  setRefreshCookie(res, refreshToken);

  res.status(statusCode).json({
    success: true,
    data: {
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        studentCode: user.studentCode,
        targetExam: user.targetExam || '',
        isActive: user.isActive,
        createdAt: user.createdAt
      },
      token,
      refreshToken
    }
  });
}

export async function register(req: Request, res: Response): Promise<void> {
  const parsed = registerSchema.parse(req.body);

  const existing = await User.findOne({ email: parsed.email });
  if (existing) {
    throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
  }

  const passwordHash = await bcrypt.hash(parsed.password, 12);
  const studentCode = generateCode('STU', 6);

  const user = await User.create({
    name: parsed.name,
    email: parsed.email,
    passwordHash,
    role: 'student',
    studentCode,
    isActive: true,
    lastLoginAt: new Date()
  });

  await createSessionAndRespond(req, res, user, 201);
}

export async function login(req: Request, res: Response): Promise<void> {
  const parsed = loginSchema.parse(req.body);

  const user = await User.findOne({ email: parsed.email });
  if (!user) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  if (!user.isActive) {
    throw new AppError('Your account has been deactivated. Contact an administrator.', 403, 'ACCOUNT_INACTIVE');
  }

  const valid = await bcrypt.compare(parsed.password, user.passwordHash);
  if (!valid) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  user.lastLoginAt = new Date();
  await user.save();

  await createSessionAndRespond(req, res, user, 200);
}

export async function refreshSession(req: Request, res: Response): Promise<void> {
  const rawRefresh =
    (req.cookies?.[getRefreshCookieName()] as string | undefined) ||
    (typeof req.body?.refreshToken === 'string' ? req.body.refreshToken.trim() : undefined);

  if (!rawRefresh) {
    throw new AppError('Refresh token missing. Please log in again.', 401, 'SESSION_EXPIRED');
  }

  const session = await Session.findOne({
    refreshTokenHash: hashRefreshToken(rawRefresh),
    revokedAt: { $exists: false },
    refreshExpiresAt: { $gt: new Date() }
  });

  if (!session) {
    clearAuthCookie(res);
    clearRefreshCookie(res);
    throw new AppError('Session has expired. Please log in again.', 401, 'SESSION_EXPIRED');
  }

  const user = await User.findById(session.userId).select('-passwordHash');
  if (!user || !user.isActive) {
    throw new AppError('Account is inactive or not found.', 401, 'ACCOUNT_INACTIVE');
  }

  session.expiresAt = new Date(Date.now() + parseDurationToMs(env.jwtExpiresIn));
  await session.save();

  const token = signToken({
    userId: user._id.toString(),
    role: user.role,
    sessionId: session.sessionId
  });

  setAuthCookie(res, token);

  res.json({
    success: true,
    data: {
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        studentCode: user.studentCode,
        targetExam: user.targetExam || '',
        isActive: user.isActive,
        lastLoginAt: user.lastLoginAt,
        createdAt: user.createdAt
      },
      token
    }
  });
}

export async function logout(req: AuthenticatedRequest, res: Response): Promise<void> {
  if (req.user?.sessionId) {
    await Session.updateOne({ sessionId: req.user.sessionId }, { $set: { revokedAt: new Date() } });
  }
  clearAuthCookie(res);
  clearRefreshCookie(res);
  res.json({ success: true, message: 'Logged out successfully.' });
}

export async function getMe(req: AuthenticatedRequest, res: Response): Promise<void> {
  const user = await User.findById(req.user!.id).select('-passwordHash');
  if (!user) {
    throw new AppError('User not found', 404, 'NOT_FOUND');
  }
  res.json({
    success: true,
    data: {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      studentCode: user.studentCode,
      targetExam: user.targetExam || '',
      isActive: user.isActive,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt
    }
  });
}

export async function changePassword(req: AuthenticatedRequest, res: Response): Promise<void> {
  const parsed = changePasswordSchema.parse(req.body);
  const user = await User.findById(req.user!.id);
  if (!user) {
    throw new AppError('User not found', 404, 'NOT_FOUND');
  }

  const valid = await bcrypt.compare(parsed.currentPassword, user.passwordHash);
  if (!valid) {
    throw new AppError('Current password is incorrect.', 400, 'INVALID_PASSWORD');
  }

  user.passwordHash = await bcrypt.hash(parsed.newPassword, 12);
  await user.save();

  res.json({ success: true, message: 'Password updated successfully.' });
}
