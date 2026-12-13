const { randomUUID } = require('crypto');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const util = require('util');
const scrypt = util.promisify(crypto.scrypt);
const { OAuth2Client } = require('google-auth-library');
const { userSchema } = require('../validation/userSchema');
const { StatusCodes } = require('http-status-codes');

require('dotenv').config();
const oAuth2Client = new OAuth2Client(
  process.env.GOOGLE_CLIENT_ID,
  process.env.GOOGLE_CLIENT_SECRET,
  process.env.GOOGLE_REDIRECT_URI,
);

const prisma = require('../db/prisma');

const cookieFlags = (req) => {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production', // only when HTTPS is available
    sameSite: 'Strict',
  };
};

const setJwtCookie = (req, res, user) => {
  // Sign JWT
  const payload = { id: user.id, csrfToken: randomUUID() };
  const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '1h' }); // 1 hour expiration
  // Set cookie.  Note that the cookie flags have to be different in production and in test.
  res.cookie('jwt', token, { ...cookieFlags(req), maxAge: 3600000 }); // 1 hour expiration
  return payload.csrfToken; // this is needed in the body returned by logon() or register()
};

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = await scrypt(password, salt, 64);
  return `${salt}:${derivedKey.toString('hex')}`;
}

async function comparePassword(inputPassword, storedHash) {
  const [salt, key] = storedHash.split(':');
  const keyBuffer = Buffer.from(key, 'hex');
  const derivedKey = await scrypt(inputPassword, salt, 64);
  return crypto.timingSafeEqual(keyBuffer, derivedKey);
}

async function register(req, res, next) {
  if (!req.body) {
    req.body = {};
  }

  let isPerson = false;
  if (req.body.recaptchaToken) {
    const token = req.body.recaptchaToken;
    const params = new URLSearchParams();
    params.append('secret', process.env.RECAPTCHA_SECRET);
    params.append('response', token);
    params.append('remoteip', req.ip);
    const response = await fetch(
      // might throw an error that would cause a 500 from the error handler
      'https://www.google.com/recaptcha/api/siteverify',
      {
        method: 'POST',
        body: params.toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      },
    );
    const data = await response.json();
    if (data.success) isPerson = true;
    delete req.body.recaptchaToken;
  } else if (
    process.env.RECAPTCHA_BYPASS &&
    req.get('X-Recaptcha-Test') === process.env.RECAPTCHA_BYPASS
  ) {
    // might be a test environment
    isPerson = true;
  }
  if (!isPerson) {
    return res
      .status(StatusCodes.BAD_REQUEST)
      .json({ message: 'Bot verification failed. Please complete the reCAPTCHA.' });
  }

  const { error, value } = userSchema.validate(req.body, { abortEarly: false });
  if (error) {
    return res.status(400).json({
      message: 'Unable to register account using the provided credentials',
    });
  }

  value.hashedPassword = await hashPassword(value.password);
  delete value.password;
  const { name, email, hashedPassword } = value;

  try {
    const result = await prisma.$transaction(async (tx) => {
      // Create user
      const newUser = await tx.user.create({
        data: { name, email, hashedPassword },
        select: {
          id: true,
          name: true,
          email: true,
        },
      });

      // Create welcome tasks for the user
      const welcomeTasksData = [
        {
          title: 'Complete your profile',
          userId: newUser.id,
          priority: 'medium',
        },
        {
          title: 'Add your first task',
          userId: newUser.id,
          priority: 'high',
        },
        {
          title: 'Explore the app',
          userId: newUser.id,
          priority: 'low',
        },
      ];
      await tx.task.createMany({ data: welcomeTasksData });

      // Fetch the created tasks so we can return them
      const welcomeTasks = await tx.task.findMany({
        where: {
          userId: newUser.id,
          title: { in: welcomeTasksData.map((t) => t.title) },
        },
        select: {
          id: true,
          title: true,
          isCompleted: true,
          userId: true,
          priority: true,
        },
      });
      return { user: newUser, welcomeTasks };
    });
    const csrfToken = setJwtCookie(req, res, result.user);
    return res.status(201).json({
      user: result.user,
      welcomeTasks: result.welcomeTasks,
      transactionStatus: 'success',
      csrfToken,
    });
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(400).json({ error: 'Email already registered' });
    } else {
      return next(error);
    }
  }
}

async function logon(req, res) {
  const { email, password } = req.body;
  const user = await prisma.user.findUnique({
    where: {
      email: email.toLowerCase(),
    },
  });
  const goodCredentials = user && (await comparePassword(password, user.hashedPassword));
  if (goodCredentials) {
    const csrfToken = setJwtCookie(req, res, user);
    res.status(200).json({ name: user.name, email, csrfToken });
  } else {
    res.status(401).json({ message: 'Unauthorized' });
  }
}

async function googlelogon(req, res) {
  const authorizationCode = req.body.code;
  const { tokens } = await oAuth2Client.getToken(authorizationCode);
  const loginTicket = await oAuth2Client.verifyIdToken({
    idToken: tokens.id_token,
    audience: process.env.GOOGLE_CLIENT_ID,
  });

  const { name, email } = loginTicket.payload;
  let user = await prisma.user.findUnique({
    where: {
      email: email.toLowerCase(),
    },
  });
  console.log(user);
  /*
  if (user) {
    const csrfToken = setJwtCookie(req, res, user);
    return res.status(200).json({ name: user.name, email, csrfToken });
  } else {
    // Create an account for the Google user
  }
  */

  if (!user) {
    console.log('account for google user does not exist yet, create one');
    user = { email };
    if (name.length < 3) {
      user.name = name.padEnd(3, '0');
    } else if (name.length > 30) {
      user.name = name.substring(0, 30);
    } else {
      user.name = name;
    }

    user.hashedPassword = await hashPassword(
      process.env.GOOGLE_LOGON_PASSWORD_PLACEHOLDER + randomUUID(),
    );
    console.log(user);
    const result = await prisma.$transaction(async (tx) => {
      // Create user
      const newUser = await tx.user.create({
        data: user,
        select: {
          id: true,
          name: true,
          email: true,
        },
      });

      // Create welcome tasks for the user
      const welcomeTasksData = [
        {
          title: 'Complete your profile',
          userId: newUser.id,
          priority: 'medium',
        },
        {
          title: 'Add your first task',
          userId: newUser.id,
          priority: 'high',
        },
        {
          title: 'Explore the app',
          userId: newUser.id,
          priority: 'low',
        },
      ];
      await tx.task.createMany({ data: welcomeTasksData });

      // Fetch the created tasks so we can return them
      const welcomeTasks = await tx.task.findMany({
        where: {
          userId: newUser.id,
          title: { in: welcomeTasksData.map((t) => t.title) },
        },
        select: {
          id: true,
          title: true,
          isCompleted: true,
          userId: true,
          priority: true,
        },
      });
      return { user: newUser, welcomeTasks };
    });

    user = result.user;
  }

  const csrfToken = setJwtCookie(req, res, user);
  return res.status(200).json({ name: user.name, email, csrfToken });
}

function logoff(req, res) {
  res.clearCookie('jwt', cookieFlags(req));
  res.sendStatus(200);
}

module.exports = {
  register,
  logon,
  googlelogon,
  logoff,
};
