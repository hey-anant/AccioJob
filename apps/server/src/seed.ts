import type { AppConfig } from './config.js';
import { hashPassword } from './auth.js';
import { prisma } from './db.js';

export async function seedDatabase(config: AppConfig): Promise<void> {
  const email = config.adminEmail.trim().toLowerCase();
  const existingAdmin = await prisma.user.findUnique({ where: { email } });
  if (!existingAdmin) {
    const passwordHash = await hashPassword(config.adminPassword);
    await prisma.user.create({
      data: {
        email,
        passwordHash,
        name: config.adminName,
        role: 'admin',
      },
    });
  } else if (existingAdmin.role !== 'admin') {
    await prisma.user.update({
      where: { id: existingAdmin.id },
      data: { role: 'admin' },
    });
  }

  await prisma.match.upsert({
    where: { id: 'demo' },
    update: {},
    create: {
      id: 'demo',
      title: 'Night Floodlight Cup — Match 14',
      teamAName: 'Mumbai Mariners',
      teamAShort: 'MM',
      teamBName: 'Bengaluru Blazers',
      teamBShort: 'BB',
      oversPerInnings: 5,
      status: 'live',
      cycle: 1,
      lastSeq: 0,
      paused: false,
    },
  });
}
