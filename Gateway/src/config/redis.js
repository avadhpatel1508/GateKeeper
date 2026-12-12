require("dotenv").config();

const redis = require("redis");

const redisUrl = process.env.REDIS_URL?.trim() || "redis://127.0.0.1:6379";

function createRedisClient() {
  try {
    return redis.createClient({ url: redisUrl });
  } catch {
    // The URL parser can include credentials in its error output.
    throw new Error("Invalid REDIS_URL. Set a redis:// or rediss:// connection URL in Gateway/.env.");
  }
}

const client = createRedisClient();

client.on("connect", () => {
  console.log(" Redis connecting...");
});

client.on("ready", () => {
  console.log(" Redis is ready");
});

client.on("end", () => {
  console.log(" Redis connection closed");
});

client.on("reconnecting", () => {
  console.log("Redis reconnecting...");
});

client.on("error", (err) => {
  console.error(" Redis Error:", err);
});

module.exports = client;