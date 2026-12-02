package com.alz.mapper.typehandler;
import org.junit.jupiter.api.Test;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
class StringListJsonTypeHandlerTest {
 @Test void roundTripsChineseListsThroughActualLocalJsonColumn() throws Exception {
  var handler=new StringListJsonTypeHandler();
  try(var connection=DriverManager.getConnection("jdbc:h2:mem:json_lists;MODE=MySQL")) {
   connection.createStatement().execute("CREATE TABLE sample (details JSON)");
   try(var statement=connection.prepareStatement("INSERT INTO sample VALUES (?)")) {
    handler.setNonNullParameter(statement,1,List.of("录音质量提示","静音比例 20%"),null);statement.executeUpdate();
   }
   try(var rows=connection.createStatement().executeQuery("SELECT details FROM sample")) {
    assertTrue(rows.next());assertEquals(List.of("录音质量提示","静音比例 20%"),handler.getNullableResult(rows,"details"));
   }
   connection.createStatement().execute("INSERT INTO sample VALUES ('[]' FORMAT JSON)");
   try(var rows=connection.createStatement().executeQuery("SELECT details FROM sample")) {
    rows.next();rows.next();assertEquals(List.of(),handler.getNullableResult(rows,"details"));
   }
  }
 }
}
