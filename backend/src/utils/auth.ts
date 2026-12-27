import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { Response } from 'express';
import { env } from '../config/env.js';
import { User, UserRole } from '../models/User.js';
import { TestCategory } from '../models/TestCategory.js';

export interface JwtPayload {
  userId: string;
  role: UserRole;
  sessionId: string;
}

export function generateCode(prefix: string, length = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return `${prefix}-${out}`;
}

export function parseDurationToMs(spec: string): number {
  const match = /^(\d+)([smhd])$/i.exec(spec.trim());
  if (!match) return 8 * 60 * 60 * 1000;
  const val = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000
  };
  return val * (multipliers[unit] || 3600000);
}

export function signToken(payload: JwtPayload): string {
  return jwt.sign(payload, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn']
  });
}

export function verifyToken(token: string): JwtPayload {
  return jwt.verify(token, env.jwtSecret) as JwtPayload;
}

export function setAuthCookie(res: Response, token: string): void {
  res.cookie(env.cookieName, token, {
    httpOnly: true,
    secure: env.nodeEnv === 'production',
    sameSite: 'lax',
    maxAge: parseDurationToMs(env.jwtExpiresIn),
    path: '/'
  });
}

export function clearAuthCookie(res: Response): void {
  res.clearCookie(env.cookieName, {
    httpOnly: true,
    secure: env.nodeEnv === 'production',
    sameSite: 'lax',
    path: '/'
  });
}

export async function ensureInitialAdmin(): Promise<void> {
  if (!env.adminEmail || !env.adminPassword) {
    console.warn('[Bootstrap] ADMIN_EMAIL or ADMIN_PASSWORD not set. Skipping initial admin creation.');
    return;
  }

  const existingAdmin = await User.findOne({ role: 'admin' });
  if (existingAdmin) return;

  const existingByEmail = await User.findOne({ email: env.adminEmail.toLowerCase() });
  if (existingByEmail) return;

  const passwordHash = await bcrypt.hash(env.adminPassword, 12);
  await User.create({
    name: env.adminName || 'Platform Administrator',
    email: env.adminEmail.toLowerCase(),
    passwordHash,
    role: 'admin',
    isActive: true
  });
  console.log(`[Bootstrap] Initial admin account created for ${env.adminEmail.toLowerCase()}`);
}

export async function ensureDefaultCategories(): Promise<void> {
  const defaults = [
    { name: 'Mathematics', slug: 'mathematics', description: 'Quantitative and analytical mathematics exams' },
    { name: 'Physics', slug: 'physics', description: 'Classical, modern, and applied physics mock tests' },
    { name: 'Chemistry', slug: 'chemistry', description: 'Organic, inorganic, and physical chemistry' },
    { name: 'Computer Science', slug: 'computer-science', description: 'Algorithms, systems, and engineering' },
    { name: 'General Aptitude', slug: 'general-aptitude', description: 'Logical reasoning and verbal ability' }
  ];

  for (const cat of defaults) {
    await TestCategory.updateOne({ slug: cat.slug }, { $setOnInsert: cat }, { upsert: true });
  }
}
