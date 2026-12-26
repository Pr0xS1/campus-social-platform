import { openDatabase, defaultDatabasePath } from '../server/database.mjs';
import { seedDemo } from './demo-seed.mjs';

const database = openDatabase(defaultDatabasePath());
try {
  const result = await seedDemo(database);
  if (result.seeded) {
    console.log(`已写入演示数据：${result.users} 个账号、${result.posts} 条动态、${result.comments} 条评论。`);
    console.log('演示账号：90000001（阿橘）、90000002（林夏）');
    console.log(`演示密码：${result.password}`);
  } else {
    console.log(result.reason);
  }
} finally {
  database.close();
}
