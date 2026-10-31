export type Role = 'teacher' | 'student';

/** Where each role lives: /<workspace>/teacher or /<workspace>/student. */
export const basePath = (slug: string, role: Role) => `/${slug}/${role}`;
