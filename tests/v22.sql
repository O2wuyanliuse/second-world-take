PRAGMA user_version=22
CREATE TABLE worlds( id TEXT PRIMARY KEY, rev INTEGER, pos INTEGER, last INTEGER, archived INTEGER, view TEXT, changed INTEGER, saved INTEGER, edits INTEGER)
INSERT INTO worlds VALUES('36416588-41ec-42ac-bb98-b2b742e7a2e4',1,0,0,0,'{"draft":"","trail":[],"x":0,"y":0,"zoom":1,"canvasId":"root","selected":"","others":[],"panel":false}',63934218795216,63934218795216,0)
CREATE TABLE timeline( id TEXT, pos INTEGER, state TEXT, PRIMARY KEY(id,pos))
INSERT INTO timeline VALUES('36416588-41ec-42ac-bb98-b2b742e7a2e4',0,'{"name":"虚构北隘","nodes":[{"id":"483ded06-f21b-41e5-a29e-9c0eaf4139d5","kind":"事件","title":"旧道开通","body":"","life":null,"traits":"","details":{"when":"世界历 300 年"},"images":[]}],"placements":[{"nodeId":"483ded06-f21b-41e5-a29e-9c0eaf4139d5","canvasId":"root","groupId":null,"collapsed":false,"hidden":false,"pinned":null,"x":0,"y":0}],"links":[],"records":[],"sources":[],"claims":[],"candidates":[],"bin":{"nodes":[],"placements":[],"records":[],"claims":[],"groups":[],"links":[],"separate":[]},"maps":[],"works":[],"studio":{"eras":[],"major":[],"template":[],"mentions":[],"sheets":[],"cover":null,"theme":"海湾"},"origins":[]}')
CREATE TABLE points( id TEXT, seq INTEGER PRIMARY KEY, label TEXT, state TEXT, view TEXT)
CREATE TABLE current_edges( id TEXT, edge TEXT, data TEXT, PRIMARY KEY(id,edge))
CREATE TABLE images(id TEXT, hash TEXT, original TEXT NOT NULL, thumb TEXT NOT NULL, PRIMARY KEY(id,hash))
CREATE TABLE sources(id TEXT, ref TEXT, data TEXT NOT NULL, PRIMARY KEY(id,ref))
