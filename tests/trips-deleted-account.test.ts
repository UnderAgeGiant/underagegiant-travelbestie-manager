import request from 'supertest';
import express from 'express';
import { StubUserRepository, StubTripRepository, StubKarmaRepository, StubNotificationRepository, StubCollaboratorRepository } from './helpers/stubs';
import { TripController } from '../src/controllers/trip.controller';
import { KarmaController } from '../src/controllers/karma.controller';
import { CollaboratorController } from '../src/controllers/collaborator.controller';
import { createTripsRouter } from '../src/routes/trips.routes';
import { errorHandler } from '../src/middleware/error.middleware';
import { signToken } from '../src/lib/jwt';

// F90: a still-valid JWT for a deleted account (user row gone) saving a trip → 401, not 404 / 402.
function build() {
  const users = new StubUserRepository();           // empty: the JWT's user was deleted
  const trips = new StubTripRepository();
  const collaborators = new StubCollaboratorRepository(users, trips);
  const app = express();
  app.use(express.json());
  app.use('/trips', createTripsRouter(
    new TripController(trips), new KarmaController(new StubKarmaRepository(0)),
    new CollaboratorController(collaborators), collaborators, users, trips, new StubNotificationRepository(),
  ));
  app.use(errorHandler);
  return app;
}

const auth = { Authorization: `Bearer ${signToken({ userId: 'gone-user', email: 'gone@mail.com', name: 'Gone' })}` };

describe('trip saves from a deleted account (F90)', () => {
  it('PUT /trips/:id → 401 account_deleted', async () => {
    const res = await request(build()).put('/trips/11111111-1111-4111-8111-111111111111').set(auth).send({});
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'account_deleted' });
  });

  it('POST /trips/:id/clone (and every other trip write) → 401 account_deleted', async () => {
    const res = await request(build()).post('/trips/11111111-1111-4111-8111-111111111111/clone').set(auth).send({});
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'account_deleted' });
  });

  it('reads are not checked (GET /trips stays 200, empty)', async () => {
    const res = await request(build()).get('/trips').set(auth);
    expect(res.status).toBe(200);
  });

  it('POST /trips → 401 account_deleted', async () => {
    const res = await request(build()).post('/trips').set(auth).send({});
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'account_deleted' });
  });
});
