const T = globalThis.THREE;
if (!T) throw new Error('CanvasExtrudeGeometry: load three.js first, this build reads globalThis.THREE');

export const BufferAttribute = T.BufferAttribute;
export const BufferGeometry = T.BufferGeometry;
export const ExtrudeGeometry = T.ExtrudeGeometry;
export const Path = T.Path;
export const Shape = T.Shape;
export const ShapeGeometry = T.ShapeGeometry;
export const Vector2 = T.Vector2;
