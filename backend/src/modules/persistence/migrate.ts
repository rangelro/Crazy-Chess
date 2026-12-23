import { Pool } from 'pg';
import { PostgresContaRepository } from './contas.js';
import { PostgresRoomRepository } from './repository.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL é obrigatória');
const pool = new Pool({ connectionString: url });
await new PostgresRoomRepository(pool).migrate();
await new PostgresContaRepository(pool).migrate();
await pool.end();
