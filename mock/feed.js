// 首页与关注页共用的静态样例。素材地址相对于本文件解析。
const asset = (name) => new URL(`./media/${name}`, import.meta.url).href;

const aju = { id: 'user-01', nickname: '阿橘', avatarUrl: asset('aju.svg') };
const linxia = { id: 'user-02', nickname: '林夏', avatarUrl: asset('linxia.svg') };

export const following = [aju, linxia];

// 从新到旧排列。视频默认只展示封面，互动数字只用于排版。
export const posts = [
  {
    id: 'post-001',
    author: aju,
    timeLabel: '3分钟前',
    content: '今晚七点，南区操场夜跑，有人一起吗？跑三公里，东门集合！',
    imageUrls: [],
    video: null,
    likeCount: 18, commentCount: 6, bookmarkCount: 2, shareCount: 1,
  },
  {
    id: 'post-002',
    author: linxia,
    timeLabel: '18分钟前',
    content: '下午路过球场，刚好拍到这个上篮。11 号同学来认领一下照片吧！',
    imageUrls: [asset('basketball.png')],
    imageDescriptions: ['晴天的校园篮球场上，穿白色 11 号球衣的同学起跳上篮'],
    video: null,
    likeCount: 156, commentCount: 24, bookmarkCount: 12, shareCount: 8,
  },
  {
    id: 'post-003',
    author: aju,
    timeLabel: '42分钟前',
    content: '给天文社做了段流星雨动画，想放在下次观星活动的开场。',
    imageUrls: [],
    video: {
      url: asset('meteors.mp4'),
      poster: asset('meteors.jpg'),
      duration: '0:06',
      description: '流星划过山间天文台上方的星空',
    },
    likeCount: 63, commentCount: 9, bookmarkCount: 15, shareCount: 4,
  },
];

// 关注页的「全部」不传参数，选定某位用户时传入 following 中对应的 id。
export function getFollowingPosts(authorId = null) {
  return posts.filter(({ author }) =>
    following.some((user) => user.id === author.id) &&
    (authorId === null || author.id === authorId)
  );
}
