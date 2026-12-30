// Only for `pnpm schema`, which writes src/schema.ts from a database that has every migration. The migrations stay in db/.
export default {
  dialect: 'postgresql',
  out: './pulled',
  schemaFilter: ['public', 'better_auth'],
  introspect: { casing: 'preserve' },
  dbCredentials: { url: process.env.DATABASE_URL_UNPOOLED },
};
