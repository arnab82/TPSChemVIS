"""Geometries for the website demo examples (Angstrom, PySCF atom strings)."""

from __future__ import annotations

import numpy as np


def h_chain(n: int, bond: float) -> str:
    return "\n".join(f"H 0.0 0.0 {i * bond:.4f}" for i in range(n))


def h_ladder(n_pairs: int, bond: float, gap: float) -> str:
    """n_pairs H2 units stacked side by side: a 2 x n_pairs rectangular lattice."""
    lines = []
    for i in range(n_pairs):
        lines.append(f"H {i * gap:.4f} 0.0 0.0")
        lines.append(f"H {i * gap:.4f} 0.0 {bond:.4f}")
    return "\n".join(lines)


def _nh3(cr: np.ndarray, n: np.ndarray, phase: float) -> list[tuple[str, np.ndarray]]:
    u = (n - cr) / np.linalg.norm(n - cr)
    a = np.cross(u, [0.0, 0.0, 1.0] if abs(u[2]) < 0.9 else [1.0, 0.0, 0.0])
    a /= np.linalg.norm(a)
    b = np.cross(u, a)
    th = np.deg2rad(180.0 - 111.0)      # angle between N->H and the Cr->N axis
    out = [("N", n)]
    for k in range(3):
        phi = phase + 2 * np.pi * k / 3
        out.append(("H", n + 1.012 * (np.cos(th) * u + np.sin(th) * (np.cos(phi) * a + np.sin(phi) * b))))
    return out


def cr2o_ammine(r_cro: float = 1.82, r_crn: float = 2.08, r_crn_ax: float = 2.10) -> str:
    """Linear oxo-bridged [(NH3)5Cr-O-Cr(NH3)5]4+ (staggered equatorial ammines).

    Atom order: Cr(A)=0, O=1, the 20 atoms of Cr(A)'s ammines, Cr(B)=22, then
    Cr(B)'s ammines.
    """
    atoms: list[tuple[str, np.ndarray]] = [("O", np.zeros(3))]
    for sign, rot in ((-1, 0.0), (+1, np.pi / 4)):
        cr = np.array([0.0, 0.0, sign * r_cro])
        atoms.insert(0 if sign < 0 else len(atoms), ("Cr", cr))
        for k in range(4):
            ang = rot + k * np.pi / 2
            atoms += _nh3(cr, cr + r_crn * np.array([np.cos(ang), np.sin(ang), 0.0]), 0.3 * k)
        atoms += _nh3(cr, cr + np.array([0.0, 0.0, sign * r_crn_ax]), rot)
    return "\n".join(f"{s} {x:.5f} {y:.5f} {z:.5f}" for s, (x, y, z) in atoms)


if __name__ == "__main__":
    print(cr2o_ammine())
