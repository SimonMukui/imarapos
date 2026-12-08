import { Pool } from "@neondatabase/serverless";

async function testDatabaseConnection() {
  const url = "postgresql://neondb_owner:npg_N2gIRO7kxBVi@ep-delicate-leaf-bdennwy4-pooler.c-8.us-east-2.aws.neon.tech/imarapos?sslmode=require&channel_binding=require";

  console.log("🧪 Testing database connection...");
  console.log("Connection string:", url.substring(0, 80) + "...");

  const pool = new Pool({ connectionString: url, max: 1 });

  try {
    const client = await pool.connect();
    console.log("✅ Connected to database!");

    const result = await client.query("SELECT 1 as test");
    console.log("✅ Query successful:", result.rows);

    client.release();
  } catch (error) {
    console.error("❌ Database connectivity failed:", error);
  } finally {
    await pool.end();
    console.log("🔌 Connection closed");
  }
}

testDatabaseConnection();