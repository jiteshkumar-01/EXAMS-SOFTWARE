import { Request, Response, NextFunction } from 'express';
import 'multer';
import { env } from '../config/env.js';
import { verifyToken } from '../utils/auth.js';
import { AppError } from '../utils/errors.js';
import { Session } from '../models/Session.js';
import { User, UserRole } from '../models/User.js';

export interface AuthenticatedRequest extends Request {
  cookies: Record<string, string>;
  user?: {
    id: string;
    name: string;
    email: string;
    role: UserRole;
    sessionId: string;
  };
}

export async function authenticate(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    let token: string | undefined = req.cookies?.[env.cookieName];

    if (!token && req.headers.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.slice(7).trim();
    }

    if (!token) {
      return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
    }

    let payload;
    try {
      payload = verifyToken(token);
    } catch {
      return next(new AppError('Invalid or expired session', 401, 'SESSION_EXPIRED'));
    }

    const session = await Session.findOne({
      sessionId: payload.sessionId,
      revokedAt: { $exists: false },
      expiresAt: { $gt: new Date() }
    });

    if (!session) {
      return next(new AppError('Session has expired or been revoked', 401, 'SESSION_EXPIRED'));
    }

    const user = await User.findById(payload.userId).select('-passwordHash');
    if (!user || !user.isActive) {
      return next(new AppError('Account is inactive or not found', 401, 'ACCOUNT_INACTIVE'));
    }

    req.user = {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      sessionId: payload.sessionId
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
    }
    if (!roles.includes(req.user.role)) {
      return next(new AppError('Forbidden: insufficient permissions', 403, 'FORBIDDEN'));
    }
    next();
  };
}
