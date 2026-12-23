import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { AuthService } from '../src/modules/auth/service.js';
import { PostgresContaRepository } from '../src/modules/persistence/contas.js';
import { PostgresRoomRepository } from '../src/modules/persistence/repository.js';
import { RoomService } from '../src/modules/rooms/rooms.js';

const url = process.env.DATABASE_URL;
const opcoes = { skip: !url };
const unico = Date.now().toString(36).toUpperCase();
let pool: Pool;

before(async () => {
  if (!url) return;
  pool = new Pool({ connectionString: url });
  await new PostgresRoomRepository(pool).migrate();
  await new PostgresContaRepository(pool).migrate();
});
after(() => pool?.end());

test('Postgres salva e uma nova instância carrega a sala com seu dono', opcoes, async () => {
  const publisher = { publish() {}, publishRooms() {} };
  const primeira = new RoomService(new PostgresRoomRepository(pool), publisher);
  primeira.create(`T${unico}`, 'ana');
  await primeira.concluirGravacoes();
  const segunda = new RoomService(new PostgresRoomRepository(pool), publisher);
  await segunda.load();
  assert.equal(segunda.lugarDe(segunda.get(`T${unico}`)!, 'ana'), 'branco');
});

test('contas e sessões sobrevivem ao reinício do servidor', opcoes, async () => {
  const novo = () => new AuthService(new PostgresContaRepository(pool), 60_000, 4);
  const email = `${unico}@x.test`.toLowerCase();
  const cadastros = await Promise.allSettled([novo().register('Ana', email, 'segura123'), novo().register('Eva', email, 'segura456')]);
  assert.deepEqual(cadastros.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  const { id } = (cadastros.find((r) => r.status === 'fulfilled') as PromiseFulfilledResult<{ id: string }>).value;
  const { sessionId, token } = await novo().abrirSessao(id);
  assert.equal((await novo().usuarioDaSessao(sessionId, id))?.email, email);
  const [a, b] = await Promise.all([novo().renovarSessao(sessionId, token), novo().renovarSessao(sessionId, token)]) as { token: string }[];
  assert.equal(a.token, b.token);

  const perfil = { googleId: randomUUID(), email, nome: 'Ana', autoritativo: true };
  await assert.rejects(novo().loginGoogle(perfil), /Digite a senha/);
  assert.equal((await novo().loginGoogle(perfil, { assumir: true })).usuario.id, id);
  assert.equal((await novo().loginGoogle(perfil)).usuario.id, id);
  assert.equal(await novo().usuarioDaSessao(sessionId, id), undefined);
});
