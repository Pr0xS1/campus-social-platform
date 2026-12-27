package campus.upload;

import org.apache.ibatis.annotations.*;

@Mapper
interface UploadMapper {
    @Insert("INSERT INTO uploads(url,userId,mime,byteSize,createdAt) VALUES(#{url},#{me},#{mime},#{size},#{time})")
    void save(String url, String me, String mime, int size, String time);

    @Select("""
        SELECT userId,mime,EXISTS(SELECT 1 FROM post_images i JOIN posts p ON p.id=i.postId
          WHERE i.url=#{url} AND p.visibility='public') AS shared
        FROM uploads WHERE url=#{url}
        """)
    UploadDto.Access access(String url);
}
