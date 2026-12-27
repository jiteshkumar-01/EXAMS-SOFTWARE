import { z } from 'zod';

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Invalid email address').toLowerCase(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password too long')
});

export const loginSchema = z.object({
  email: z.string().trim().email('Invalid email address').toLowerCase(),
  password: z.string().min(1, 'Password is required')
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128)
});

export const securityPolicySchema = z.object({
  requireFullscreen: z.boolean().default(true),
  lockOnTabSwitch: z.boolean().default(true),
  lockOnFullscreenExit: z.boolean().default(true),
  lockOnBackNavigation: z.boolean().default(true),
  maxFocusWarnings: z.coerce.number().int().min(1).max(20).default(3)
});

export const createTestSchema = z.object({
  title: z.string().trim().min(2, 'Title is required').max(200),
  subject: z.string().trim().min(2, 'Subject is required').max(100),
  categoryId: z.string().optional(),
  description: z.string().trim().max(2000).optional().default(''),
  instructions: z.string().trim().max(4000).optional(),
  durationMinutes: z.coerce.number().int().min(1, 'Duration must be at least 1 minute').max(600),
  maxAttempts: z.coerce.number().int().min(1).max(50).default(1),
  status: z.enum(['draft', 'scheduled', 'published', 'active', 'completed', 'archived']).default('draft'),
  availableFrom: z.string().datetime().optional().or(z.literal('')),
  availableUntil: z.string().datetime().optional().or(z.literal('')),
  securityPolicy: securityPolicySchema.optional()
});

export const updateTestSchema = createTestSchema.partial();

export const publishTestSchema = z.object({
  status: z.enum(['draft', 'scheduled', 'published', 'active', 'completed', 'archived']).default('published'),
  availableFrom: z.string().datetime().optional().nullable(),
  availableUntil: z.string().datetime().optional().nullable()
});

export const heartbeatSchema = z.object({
  currentPage: z.coerce.number().int().min(1).optional(),
  fullscreenActive: z.boolean().optional()
});

export const violationSchema = z.object({
  type: z.enum([
    'TAB_SWITCH',
    'FULLSCREEN_EXIT',
    'WINDOW_BLUR',
    'BACK_NAVIGATION',
    'CONTEXT_MENU',
    'COPY_ATTEMPT',
    'OTHER'
  ]),
  details: z.string().max(500).optional().default(''),
  metadata: z.record(z.unknown()).optional()
});

export const adminUnlockSchema = z.object({
  reason: z.string().trim().max(500).optional().default('Approved by administrator')
});

export const adminResetPasswordSchema = z.object({
  newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128)
});
