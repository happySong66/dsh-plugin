//go:build !windows

package main

func scheduleSelfDelete(self, root string) error { return nil }
