import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { badRequest } from './errors.js';

export const hashPassword = (password: string) => argon2.hash(password, { type: argon2.argon2id });

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

// Verified against when the account does not exist, so response time doesn't reveal it.
let dummyHash: Promise<string> | undefined;
export function verifyAgainstDummy(password: string): Promise<boolean> {
  dummyHash ??= hashPassword('not-a-real-password-for-timing');
  return dummyHash.then((h) => verifyPassword(h, password));
}

const COMMON_PASSWORDS = new Set([
  'password',
  'password1',
  'password123',
  '1234567890',
  '123456789012',
  'qwertyuiop',
  'iloveyou123',
  'welcome123',
  'admin12345',
  'letmein1234',
]);

/**
 * Minimum length, no trivially common passwords. A breached-password lookup
 * (k-anonymity range API) is still to be added; see docs/06-roadmap.md.
 */
export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password must be at most 128 characters')
  .refine((p) => !COMMON_PASSWORDS.has(p.toLowerCase()), 'That password is too common');

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
export const randomToken = () => randomBytes(32).toString('base64url');

export const RESERVED_SLUGS = new Set([
  'api',
  'login',
  'register',
  'signup',
  'platform',
  'admin',
  'app',
  'www',
  'help',
  'support',
  'docs',
  'public',
  'health',
  'static',
  'assets',
  'terms',
  'privacy',
]);

export const slugSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{2,39}$/, 'Use 3–40 lowercase letters, numbers or hyphens')
  .refine((s) => !RESERVED_SLUGS.has(s), 'That name is reserved');

/** Rejects a password that appears in a known data breach (when that check is turned on). */
export async function assertNotBreached(app: FastifyInstance, password: string): Promise<void> {
  if (await app.isBreachedPassword(password)) {
    throw badRequest(
      'BREACHED_PASSWORD',
      'That password has appeared in a data breach. Please choose a different one.',
    );
  }
}
