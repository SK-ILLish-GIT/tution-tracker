export type Role = 'admin' | 'teacher' | 'student';

/** Staff (admin and teacher) share /<workspace>/teacher; students live in /<workspace>/student. */
export const basePath = (slug: string, role: Role) =>
  `/${slug}/${role === 'student' ? 'student' : 'teacher'}`;

export const isStaff = (role: string | undefined): role is 'admin' | 'teacher' =>
  role === 'admin' || role === 'teacher';
