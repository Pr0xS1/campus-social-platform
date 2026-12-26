import { randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const DEMO_PASSWORD = 'litchiDemo123';

async function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await derive(password, salt, 64);
  return salt + ':' + key.toString('hex');
}

// 仅用于本地演示和答辩：写入两位虚构学生、三条动态、示例评论和点赞。
// 幂等：已有演示账号、学号冲突或库中已经有动态时不再写入。
export async function seedDemo(db) {
  const conflict = db.prepare(`SELECT id FROM users
    WHERE id IN ('user-01','user-02') OR studentId IN ('90000001','90000002') LIMIT 1`).get();
  if (conflict) return { seeded: false, reason: '演示账号或演示学号已存在，未重复写入' };
  const existingPosts = Number(db.prepare('SELECT COUNT(*) AS count FROM posts').get().count);
  if (existingPosts > 0) return { seeded: false, reason: '数据库中已有动态，未写入演示数据' };

  const hash = await passwordHash(DEMO_PASSWORD);
  const now = Date.now();
  const minutesAgo = (minutes) => new Date(now - minutes * 60_000).toISOString();
  const users = [
    {
      id: 'user-01', studentId: '90000001', nickname: '阿橘',
      avatarUrl: '/mock/media/aju.svg', bio: '喜欢夜跑和摄影，记录校园里的每个傍晚。',
      interests: ['跑步', '摄影'],
    },
    {
      id: 'user-02', studentId: '90000002', nickname: '林夏',
      avatarUrl: '/mock/media/linxia.svg', bio: '篮球场边常驻摄影师。',
      interests: ['篮球', '摄影'],
    },
  ];
  const posts = [
    { id: 'post-001', authorId: 'user-01', createdAt: minutesAgo(3), content: '今晚七点，南区操场夜跑，有人一起吗？跑三公里，东门集合！', images: [] },
    { id: 'post-002', authorId: 'user-02', createdAt: minutesAgo(18), content: '下午路过球场，刚好拍到这个上篮。11 号同学来认领一下照片吧！', images: ['/mock/media/basketball.png'] },
    { id: 'post-003', authorId: 'user-01', createdAt: minutesAgo(42), content: '给天文社做了段流星雨动画，想放在下次观星活动的开场。', images: ['/mock/media/meteors.jpg'] },
  ];
  const comments = [
    { id: 'seed-comment-001', postId: 'post-001', authorId: 'user-02', content: '算我一个，七点东门见！', createdAt: minutesAgo(2) },
    { id: 'seed-comment-002', postId: 'post-001', authorId: 'user-01', content: '好呀，记得穿亮色衣服，跑完一起拉伸。', createdAt: minutesAgo(1) },
    { id: 'seed-comment-003', postId: 'post-002', authorId: 'user-01', content: '这张抓拍太有感觉了！11 号同学快来看看。', createdAt: minutesAgo(15) },
    { id: 'seed-comment-004', postId: 'post-002', authorId: 'user-02', content: '谢谢阿橘，我也很喜欢这张。', createdAt: minutesAgo(12) },
    { id: 'seed-comment-005', postId: 'post-003', authorId: 'user-02', content: '流星雨动画的氛围感拉满了，观星活动加油！', createdAt: minutesAgo(30) },
  ];
  const likes = [
    ['post-001', 'user-02', minutesAgo(1)],
    ['post-002', 'user-01', minutesAgo(11)],
    ['post-003', 'user-02', minutesAgo(25)],
  ];

  db.exec('BEGIN IMMEDIATE');
  try {
    const insertUser = db.prepare(`INSERT INTO users(id, studentId, passwordHash, role, nickname, avatarUrl, bio, interests)
      VALUES(?, ?, ?, 'student', ?, ?, ?, ?)`);
    for (const user of users) {
      insertUser.run(user.id, user.studentId, hash, user.nickname, user.avatarUrl, user.bio, JSON.stringify(user.interests));
    }
    const insertPost = db.prepare('INSERT INTO posts(id, authorId, content, visibility, createdAt) VALUES(?,?,?,?,?)');
    const insertImage = db.prepare('INSERT INTO post_images(postId, url, position) VALUES(?,?,?)');
    for (const post of posts) {
      insertPost.run(post.id, post.authorId, post.content, 'public', post.createdAt);
      post.images.forEach((url, index) => insertImage.run(post.id, url, index));
    }
    const insertComment = db.prepare('INSERT INTO comments(id, postId, authorId, content, createdAt) VALUES(?,?,?,?,?)');
    for (const comment of comments) {
      insertComment.run(comment.id, comment.postId, comment.authorId, comment.content, comment.createdAt);
    }
    const insertLike = db.prepare('INSERT INTO likes(postId, userId, createdAt) VALUES(?,?,?)');
    for (const like of likes) insertLike.run(...like);
    db.exec('COMMIT');
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    throw error;
  }
  return {
    seeded: true,
    users: users.length,
    posts: posts.length,
    comments: comments.length,
    password: DEMO_PASSWORD,
  };
}
