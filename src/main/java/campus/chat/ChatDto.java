package campus.chat;

import campus.common.Api.Author;
import com.fasterxml.jackson.annotation.*;
import java.util.List;

class ChatDto {
    record Send(String kind, String clientMessageId, String text, String postId) {}
    record Action(String action) {}
    record Read(Long throughMessageId) {}
    record Chat(Long conversationId, Author peer, String state, boolean canSendText, boolean canShare,
                boolean canHandleRequest) {}
    record Peer(Long conversationId, String peerId, String nickname, String avatarUrl,
                String initiatorId, String requestState, String state) {
        Chat describe() {
            return new Chat(conversationId, new Author(peerId, nickname, avatarUrl), state,
                    !state.equals("waiting") && !state.equals("blocked"), state.equals("direct"),
                    state.equals("request") || state.equals("ignored"));
        }
    }
    record Target(String id, String nickname, String avatarUrl, long latest) {}
    record Counts(String userId, long messages, long requests, long notifications) {}
    record Totals(long messages, long requests) {}
    record Latest(long id, String kind, String text, String createdAt, String senderId) {}
    record Conversation(@JsonUnwrapped Chat chat, long unread, Latest lastMessage) {}
    record Entry(long conversationId, String peerId, String nickname, String avatarUrl, String state,
                 long unread, long lastId, String kind, String body, String createdAt, String senderId) {
        Conversation view() {
            var peer = new Peer(conversationId, peerId, nickname, avatarUrl, null, null, state);
            return new Conversation(peer.describe(), unread, new Latest(lastId, kind, body, createdAt, senderId));
        }
    }
    record Preview(String id, String author, String excerpt, String thumbnail) {}
    record Message(long id, String senderId, String kind, String text, String postId, String createdAt,
                   @JsonIgnore long conversationId, @JsonIgnore String author, @JsonIgnore String excerpt,
                   @JsonIgnore String thumbnail) {
        @JsonProperty("post")
        public Preview preview() { return postId == null ? null : new Preview(postId, author, excerpt, thumbnail); }
    }
    record History(Chat chat, List<Message> items, Object nextCursor, List<Long> invalidated) {}
    record Sent(Message message, Chat chat) {}
}
