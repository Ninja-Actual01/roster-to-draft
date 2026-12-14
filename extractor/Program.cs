using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using MaddenSaveConverter.Tdb2;

if (args.Length < 2)
{
    Console.Error.WriteLine("usage: roster-extract <ROSTER-save> <output.json>");
    return 2;
}

var rf = RosterFile.Load(args[0]);
var play = rf.Db.Tables.FirstOrDefault(t => t.Name == "PLAY")
    ?? throw new InvalidDataException("PLAY table not found");

static object FieldValue(Tdb2Field f) =>
    f.Type switch
    {
        Tdb2Field.TYPE_STRING => f.StringValue,
        Tdb2Field.TYPE_FLOAT => f.FloatValue,
        _ => f.IntValue
    };

var players = new List<Dictionary<string, object>>();
foreach (var rec in play.Records)
{
    if (!rec.Fields.TryGetValue("PYRP", out var pyrp) || pyrp.IntValue != 0)
        continue;

    var d = new Dictionary<string, object>(StringComparer.Ordinal);
    foreach (var (name, field) in rec.Fields)
    {
        if (field.Type == Tdb2Field.TYPE_SUBTABLE || field.Type == Tdb2Field.TYPE_SUBTABLE_COMPRESSED)
            continue;
        d[name] = FieldValue(field);
    }
    d["_row"] = rec.Index;
    players.Add(d);
}

var payload = new Dictionary<string, object> { ["players"] = players };
var json = JsonSerializer.Serialize(payload, new JsonSerializerOptions { WriteIndented = false });
File.WriteAllText(args[1], json);
Console.WriteLine($"players={players.Count} -> {args[1]}");
return 0;
