package com.alz.mapper.typehandler;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.ibatis.type.BaseTypeHandler;
import org.apache.ibatis.type.JdbcType;

import java.sql.CallableStatement;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;

public class StringListJsonTypeHandler extends BaseTypeHandler<List<String>> {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();
    private static final TypeReference<List<String>> STRING_LIST = new TypeReference<>() { };

    @Override
    public void setNonNullParameter(PreparedStatement statement, int index,
                                    List<String> parameter, JdbcType jdbcType) throws SQLException {
        try {
            statement.setString(index, OBJECT_MAPPER.writeValueAsString(parameter));
        } catch (JsonProcessingException exception) {
            throw new SQLException("无法序列化筛查明细", exception);
        }
    }

    @Override
    public List<String> getNullableResult(ResultSet resultSet, String columnName) throws SQLException {
        return parse(resultSet.getString(columnName));
    }

    @Override
    public List<String> getNullableResult(ResultSet resultSet, int columnIndex) throws SQLException {
        return parse(resultSet.getString(columnIndex));
    }

    @Override
    public List<String> getNullableResult(CallableStatement statement, int columnIndex) throws SQLException {
        return parse(statement.getString(columnIndex));
    }

    private List<String> parse(String json) throws SQLException {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            // H2 JSON 在 setString 后返回一层 JSON 字符串，兼容既有本机数据。
            var node = OBJECT_MAPPER.readTree(json);
            if (node.isTextual()) node = OBJECT_MAPPER.readTree(node.textValue());
            if (!node.isArray()) throw new SQLException("筛查明细必须为数组");
            for (var item : node) if (!item.isTextual()) throw new SQLException("筛查明细必须为文字");
            return List.copyOf(OBJECT_MAPPER.readValue(node.toString(), STRING_LIST));
        } catch (JsonProcessingException exception) {
            throw new SQLException("无法解析筛查明细", exception);
        }
    }
}
