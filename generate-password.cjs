const argon2 = require("argon2");
const readline = require("readline");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

rl.question("Enter your temporary admin password: ", async (password) => {
  try {
    const hash = await argon2.hash(password, {
      type: argon2.argon2id,
    });

    console.log("\nYour Argon2id hash:\n");
    console.log(hash);
  } catch (error) {
    console.error(error);
  } finally {
    rl.close();
  }
});
