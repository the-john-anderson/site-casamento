/** Linha do horizonte e beira da praça, medidas a partir da linha dos pés (negativo é ao fundo). */
export const HORIZON = -64;
export const SHORE = -20;

/** Distância entre o centro de uma cena e o da seguinte, na linha dos pés. */
export const SCENE_GAP = 360;

/**
 * Velocidade de cada distância quando a câmera anda: 1 na linha dos pés, 0 no horizonte. É também a
 * escala do piso, e por isso as fiadas de tijolo e os objetos em cima delas andam juntos.
 */
export function depthSpeed(depth: number): number {
  return depth <= 0 ? Math.max(0, 1 - depth / HORIZON) : 1 + depth / 110;
}
