package campus.account;

import java.util.List;

public class AccountDto {
    public record User(String id, String studentId, String passwordHash, String role, String nickname,
                       String avatarUrl, String bio, String interests, boolean banned,
                       long followingCount, long followerCount) {}
    public record Profile(String id, String nickname, String avatarUrl, String bio, List<String> interests,
                          long followingCount, long followerCount, String studentId, String role, boolean banned) {}
    public record Input(String studentId, String password, Boolean rememberMe, String nickname,
                        String avatarUrl, String bio, List<String> interests, String code, String newPassword) {}
    public record Status(Boolean banned) {}
}
