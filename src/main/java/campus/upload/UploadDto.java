package campus.upload;

class UploadDto {
    record Stored(String url, String mime, int size) {}
    record Access(String userId, String mime, boolean shared) {}
    record Image(byte[] data, String mime, String cache) {}
}
