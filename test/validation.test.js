const { userSchema } = require('../validation/userSchema');
const { taskSchema, patchTaskSchema } = require('../validation/taskSchema');

describe('user object validation tests', () => {
  it("1. doesn't permit a trivial password", () => {
    const { error } = userSchema.validate(
      { name: 'Bob', email: 'bob@sample.com', password: 'password' },
      { abortEarly: false },
    );
    expect(error.details.find((detail) => detail.context.key == 'password')).toBeDefined();
  });

  it('2. The user schema requires that an email be specified.', () => {});
  it('3. The user schema does not accept an invalid email.', () => {});
  it('4. The user schema requires a password.', () => {});
  it('5. The user schema requires name.', () => {});
  it('6. The name must be valid (3 to 30 characters).', () => {});
  it('7. If validation is performed on a valid user object, error comes back falsy.', () => {});
});

describe('task object validation tests', () => {
  it('8. The task schema requires a title.', () => {});
  it('9. If an isCompleted value is specified, it must be valid.', () => {});
  it('10. If an isCompleted value is not specified but the rest of the object is valid, a default of false is provided by validation.', () => {});
  it('11. If isCompleted in the provided object has the value true, it remains true after validation.', () => {});
});

describe('tests for patching tasks', () => {
  it('12. The patchTaskSchema does not require a title.', () => {});
  it('13. If no value is provided for isCompleted this remains undefined in the returned value.', () => {});
});
