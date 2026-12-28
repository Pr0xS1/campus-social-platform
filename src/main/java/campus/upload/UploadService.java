package campus.upload;

import campus.account.Session;
import campus.upload.UploadDto.*;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import javax.imageio.ImageIO;
import net.coobird.thumbnailator.Thumbnails;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.*;
import org.springframework.web.multipart.MultipartFile;
import static campus.common.Api.*;

@Service
class UploadService {
    private final Path root;
    private final Session session;
    private final UploadMapper db;
    private static final Map<String,String> EXT = Map.of("image/jpeg","jpg","image/png","png",
            "image/webp","webp","image/gif","gif");

    UploadService(@Value("${litchi.upload-dir}") String path, Session session, UploadMapper db) {
        root = Path.of(path).toAbsolutePath().normalize();
        this.session = session;
        this.db = db;
    }

    private String detect(byte[] bytes) {
        String signature = HexFormat.of().formatHex(bytes, 0, Math.min(12, bytes.length));
        if (signature.startsWith("89504e470d0a1a0a")) return "image/png";
        if (signature.startsWith("ffd8ff")) return "image/jpeg";
        if (signature.startsWith("474946383761") || signature.startsWith("474946383961")) return "image/gif";
        if (signature.matches("52494646.{8}57454250")) return "image/webp";
        return "";
    }

    @Transactional(rollbackFor=IOException.class)
    public Stored upload(List<MultipartFile> files) throws IOException {
        String me = session.require();
        validate(files != null && files.size() == 1, "每次请选择一张图片，表单字段名为 image");
        var file = files.get(0);
        check(file.getSize() <= 5242880, 413, "PAYLOAD_TOO_LARGE", "单张图片不能超过 5 MB");
        byte[] bytes = file.getBytes();
        String mime = detect(bytes);
        validate(!mime.isEmpty() && mime.equals(file.getContentType()), "图片内容与文件类型不一致或不支持");
        String name = id() + "." + EXT.get(mime);
        String url = "/uploads/" + name;
        Files.createDirectories(root);
        Path path = Files.createFile(root.resolve(name));
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status == STATUS_ROLLED_BACK) {
                    try { Files.deleteIfExists(path); }
                    catch (IOException e) { throw new UncheckedIOException(e); }
                }
            }
        });
        Files.write(path, bytes);
        db.save(url, me, mime, bytes.length, now());
        return new Stored(url, mime, bytes.length);
    }

    Image read(String name, String size, boolean download) throws IOException {
        found(name.matches("[a-f0-9-]{36}[.](jpg|png|webp|gif)"), "文件不存在");
        Access access = db.access("/uploads/" + name);
        found(access != null && (access.shared() || access.userId().equals(session.viewer())), "文件不存在");
        Path path = root.resolve(name);
        found(Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS), "文件不存在");
        boolean preview = !download && ("thumb".equals(size) || "preview".equals(size));
        String cache = !access.shared() || download ? "private, no-store" :
                preview ? "public, max-age=0, must-revalidate" : "public, max-age=31536000, immutable";
        if (!preview) return new Image(Files.readAllBytes(path), access.mime(), cache);
        Path dir = Files.createDirectories(root.resolve(".previews"));
        found(!Files.isSymbolicLink(dir), "文件不存在");
        Path target = dir.resolve(name + "." + size + ".webp");
        if (!Files.exists(target, LinkOption.NOFOLLOW_LINKS)) {
            int bound = "thumb".equals(size) ? 480 : 1200;
            makePreview(path, target, bound);
        }
        found(Files.isRegularFile(target, LinkOption.NOFOLLOW_LINKS), "文件不存在");
        return new Image(Files.readAllBytes(target), "image/webp", cache);
    }

    private void makePreview(Path source, Path target, int bound) throws IOException {
        try (var stream = ImageIO.createImageInputStream(source.toFile())) {
            var readers = ImageIO.getImageReaders(stream);
            validate(readers.hasNext(), "图片无法解码");
            var reader = readers.next();
            try {
                reader.setInput(stream);
                int width = reader.getWidth(0), height = reader.getHeight(0);
                validate((long) width * height <= 40000000L, "图片像素过大");
                bound = Math.min(bound, Math.max(width, height));
            } finally {
                reader.dispose();
            }
        }
        Path temp = Files.createTempFile(target.getParent(), "preview-", ".tmp");
        try {
            try (var out = Files.newOutputStream(temp)) {
                Thumbnails.of(source.toFile()).size(bound, bound).outputFormat("webp").outputQuality(0.82).toOutputStream(out);
            }
            Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(temp);
        }
    }
}
