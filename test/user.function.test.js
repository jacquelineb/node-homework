require('dotenv').config();
const request = require('supertest');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
const prisma = require('../db/prisma');
let agent;
let saveRes;
const { app, server } = require('../app');

beforeAll(async () => {
  // clear database
  await prisma.task.deleteMany(); // delete all tasks
  await prisma.user.deleteMany(); // delete all users
  agent = request.agent(app);
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
});

describe('register a user ', () => {
  let saveRes = null; // we'll declare this out here, so that we can reference it in several tests
  it('46. it creates the user entry', async () => {
    const newUser = {
      name: 'John Deere',
      email: 'jdeere@example.com',
      password: 'Pa$$word20',
    };
    saveRes = await agent.post('/api/users/register').send(newUser);
    expect(saveRes.statusCode).toBe(201);
  });

  it('47. Registration returns an object with the expected name.', () => {
    expect(saveRes.body.user.name).toBe('John Deere');
  });

  it('48. Test that the returned object includes a csrfToken.', () => {
    expect(saveRes.body.csrfToken).toBeDefined();
  });

  it('49. You can logon as the newly registered user.', async () => {
    const userCredentials = {
      email: 'jdeere@example.com',
      password: 'Pa$$word20',
    };
    saveRes = await agent.post('/api/users/logon').send(userCredentials);
    expect(saveRes.statusCode).toBe(200);
  });

  it('50. Verify that you are logged in: /api/tasks should not return a 401', async () => {
    const taskRes = await agent.get('/api/tasks'); // don't use same res object for multiple controller calls
    expect(taskRes.statusCode).not.toBe(401);
  });

  it('51. Verify that you can log out.', async () => {
    saveRes = await agent.post('/api/users/logoff');
    expect(saveRes.statusCode).toBe(200);
  });

  it('52. Make sure that you are really logged out: /api/tasks should now return a 401', async () => {
    const taskRes = await agent.get('/api/tasks'); // don't use same res object for multiple controller calls
    expect(taskRes.statusCode).toBe(401);
  });
});
