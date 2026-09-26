/**
 * Bootstrap del superadministrador global.
 *
 * En una instalación pre-multi-centro (o recién migrada) no hay ningún
 * superadmin. Este script promueve a superadmin al primer usuario admin activo
 * cuando no exista ya un superadministrador:
 *
 *   npm run db:bootstrap        # promueve al primer admin activo
 *
 * En la migración 0005 esto se hace automáticamente cuando hay exactamente un
 * admin activo; este script cubre el caso de varios admins (elige el más
 * antiguo) para instalaciones que ya tenían la BD.
 */
import { eq, sql } from "drizzle-orm";
import { db } from "./client.ts";
import { users } from "./schema.ts";

function main() {
  const anySuper = db.select().from(users).where(sql`superadmin = 1`).get();
  if (anySuper) {
    console.log("✅ Ya existe un superadministrador global; no se cambia nada.");
    process.exit(0);
  }
  const admins = db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(sql`role = 'admin' AND active = 1`)
    .orderBy(users.id)
    .all();
  if (!admins.length) {
    console.error("✗ No hay ningún usuario admin activo. Crea uno primero (npm run db:seed).");
    process.exit(1);
  }
  const chosen = admins[0];
  db.update(users).set({ superadmin: true }).where(eq(users.id, chosen.id)).run();
  console.log(`🔑 ${chosen.name} (${chosen.email}) promovido a superadministrador global.`);
  console.log("   Es el admin global: gestiona centros desde Configuración → Centros.");
}

main();