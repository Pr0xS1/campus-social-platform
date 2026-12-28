package campus.social;

import java.util.List;

class SocialDto {
    record Search(String keyword, String cursor, Integer limit) {}
    record Match(String id, String nickname, String avatarUrl, String bio, String interests,
                 int priority, boolean followed, long total) {}
    record Person(String id, String nickname, String avatarUrl, String bio, List<String> interests,
                  long followingCount, long followerCount, boolean followedByMe) {}
    record Stats(long followingCount, long followerCount, boolean followedByMe) {}
    record Connection(String id, String nickname, String avatarUrl, String createdAt) {}
    record Result(String id, String nickname, String avatarUrl, String bio, List<String> interests,
                  boolean followedByMe, boolean isMe, String matchType) {}
    record Results(List<Result> items, long total, boolean loginForStudentId, Object nextCursor) {}
}
