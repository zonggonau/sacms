"use client"

import { useRef, useState, useTransition } from "react"
import { useSession } from "next-auth/react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Loader2, Save, User as UserIcon, Mail, Shield, Key, Camera, Trash2 } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { updateProfileAction } from "@/actions/profile"

interface UserProfileProps {
  initialData?: {
    name: string
    email: string
    role: string
    image?: string | null
  }
}

export function UserProfile({ initialData }: UserProfileProps) {
  const { update } = useSession()
  const { toast } = useToast()
  const [isPending, startTransition] = useTransition()
  const [saving, setSaving] = useState(false)
  const [avatarLoading, setAvatarLoading] = useState(false)
  const avatarInputRef = useRef<HTMLInputElement>(null)

  const [name, setName] = useState(initialData?.name || "")
  const [email] = useState(initialData?.email || "")
  const [role] = useState(initialData?.role || "user")
  const [avatarUrl, setAvatarUrl] = useState<string | null>(initialData?.image ?? null)
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [currentPassword, setCurrentPassword] = useState("")

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ""
    if (!file) return

    setAvatarLoading(true)
    try {
      const formData = new FormData()
      formData.append("file", file)
      const res = await fetch("/api/user/avatar", { method: "POST", body: formData })
      const result = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast({
          title: "Gagal Mengunggah Foto",
          description: result.error || "Format atau ukuran gambar tidak didukung.",
          variant: "destructive",
        })
        return
      }
      setAvatarUrl(result.url || null)
      await update({ image: result.url || null })
      toast({ title: "Foto Profil Diperbarui", description: "Avatar akun berhasil diperbarui." })
    } catch {
      toast({ title: "Koneksi Gagal", description: "Tidak dapat mengunggah foto profil.", variant: "destructive" })
    } finally {
      setAvatarLoading(false)
    }
  }

  const handleAvatarRemove = async () => {
    setAvatarLoading(true)
    try {
      const res = await fetch("/api/user/avatar", { method: "DELETE" })
      if (!res.ok) {
        toast({ title: "Gagal Menghapus Foto", description: "Tidak dapat menghapus avatar.", variant: "destructive" })
        return
      }
      setAvatarUrl(null)
      await update({ image: null })
      toast({ title: "Foto Profil Dihapus" })
    } catch {
      toast({ title: "Koneksi Gagal", description: "Tidak dapat menghubungi server.", variant: "destructive" })
    } finally {
      setAvatarLoading(false)
    }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (password) {
      if (password.length < 8) {
        toast({
          title: "Perhatian",
          description: "Kata sandi baru minimal 8 karakter.",
          variant: "destructive"
        })
        return
      }
      if (password !== confirmPassword) {
        toast({
          title: "Perhatian",
          description: "Konfirmasi kata sandi tidak cocok.",
          variant: "destructive"
        })
        return
      }
    }

    setSaving(true)
    startTransition(async () => {
      try {
        const result = await updateProfileAction({
          name,
          password: password || undefined,
          currentPassword: currentPassword || undefined,
        })

        if (result.success) {
          await update({ name: result.user?.name }) // Update NextAuth session
          setPassword("")
          setConfirmPassword("")
          setCurrentPassword("")
          toast({
            title: "Profil Diperbarui",
            description: "Profil Anda telah berhasil diperbarui.",
          })
        } else {
          toast({
            title: "Gagal Memperbarui",
            description: result.error || "Gagal memperbarui profil.",
            variant: "destructive"
          })
        }
      } catch (error) {
        toast({
          title: "Terjadi Kesalahan",
          description: "Terjadi kesalahan yang tidak terduga.",
          variant: "destructive"
        })
      } finally {
        setSaving(false)
      }
    })
  }

  return (
    <div className="max-w-4xl mx-auto py-8 px-4 sm:px-6 lg:px-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-foreground">Profil Saya</h1>
        <p className="text-muted-foreground mt-2 text-sm">Kelola informasi pribadi dan pengaturan keamanan akun Anda.</p>
      </div>

      <div className="grid gap-8 md:grid-cols-3">
        <div className="md:col-span-1">
          <Card className="rounded-2xl border-border/80">
            <CardContent className="pt-6">
              <div className="flex flex-col items-center text-center">
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={name || "Foto profil"}
                    className="w-24 h-24 rounded-2xl object-cover border border-border/80 shadow-md mb-4 bg-muted"
                  />
                ) : (
                  <div className="w-24 h-24 rounded-2xl bg-gradient-to-br from-primary/80 to-primary flex items-center justify-center text-primary-foreground text-3xl font-bold shadow-md mb-4">
                    {name?.[0]?.toUpperCase() ?? "U"}
                  </div>
                )}
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                  className="hidden"
                  onChange={handleAvatarUpload}
                />
                <div className="flex items-center gap-2 mb-4">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={avatarLoading}
                    onClick={() => avatarInputRef.current?.click()}
                    className="h-7 px-2.5 text-[11px] font-semibold rounded-lg gap-1"
                  >
                    {avatarLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Camera className="h-3 w-3" />}
                    {avatarUrl ? "Ganti Foto" : "Unggah Foto"}
                  </Button>
                  {avatarUrl && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={avatarLoading}
                      onClick={handleAvatarRemove}
                      className="h-7 px-2 text-[11px] font-semibold rounded-lg text-destructive hover:text-destructive"
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  )}
                </div>
                <h3 className="text-lg font-bold">{name}</h3>
                <p className="text-xs text-muted-foreground">{email}</p>
                <div className="mt-4 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-semibold capitalize">
                  <Shield className="h-3.5 w-3.5" />
                  {role}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="md:col-span-2">
          <form onSubmit={handleSave}>
            <Card className="rounded-2xl border-border/80">
              <CardHeader>
                <CardTitle className="text-base font-bold">Informasi Pribadi</CardTitle>
                <CardDescription className="text-xs">Perbarui rincian profil dasar akun Anda.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="name" className="flex items-center gap-2 text-xs font-semibold">
                    <UserIcon className="h-3.5 w-3.5 text-muted-foreground" /> Nama Lengkap
                  </Label>
                  <Input 
                    id="name" 
                    value={name} 
                    onChange={(e) => setName(e.target.value)} 
                    placeholder="Masukkan nama lengkap" 
                    required 
                    className="h-9 text-xs rounded-xl border-border/80"
                  />
                </div>
                
                <div className="space-y-1.5">
                  <Label htmlFor="email" className="flex items-center gap-2 text-xs font-semibold">
                    <Mail className="h-3.5 w-3.5 text-muted-foreground" /> Alamat Email
                  </Label>
                  <Input 
                    id="email" 
                    type="email" 
                    value={email} 
                    disabled 
                    className="h-9 text-xs rounded-xl bg-muted/50 text-muted-foreground border-border/80" 
                  />
                  <p className="text-[10px] text-muted-foreground">Alamat email saat ini tidak dapat diubah secara langsung.</p>
                </div>

                <div className="pt-4 mt-4 border-t border-border/60">
                  <h4 className="text-xs font-bold flex items-center gap-2 mb-4">
                    <Key className="h-3.5 w-3.5 text-muted-foreground" /> Ubah Kata Sandi
                  </h4>
                  <div className="space-y-1.5 mb-4">
                    <Label htmlFor="current-password" className="text-xs font-semibold">Kata Sandi Saat Ini</Label>
                    <Input
                      id="current-password"
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Wajib diisi untuk mengubah kata sandi"
                      className="h-9 text-xs rounded-xl border-border/80"
                    />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="new-password" className="text-xs font-semibold">Kata Sandi Baru</Label>
                      <Input 
                        id="new-password" 
                        type="password" 
                        value={password} 
                        onChange={(e) => setPassword(e.target.value)} 
                        placeholder="Kosongkan jika tidak diubah" 
                        className="h-9 text-xs rounded-xl border-border/80"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="confirm-password" className="text-xs font-semibold">Konfirmasi Kata Sandi</Label>
                      <Input 
                        id="confirm-password" 
                        type="password" 
                        value={confirmPassword} 
                        onChange={(e) => setConfirmPassword(e.target.value)} 
                        placeholder="Konfirmasi kata sandi baru" 
                        className="h-9 text-xs rounded-xl border-border/80"
                      />
                    </div>
                  </div>
                </div>
              </CardContent>
              <CardFooter className="bg-muted/20 flex justify-end border-t border-border/60 p-4">
                <Button type="submit" disabled={saving || isPending} className="h-9 text-xs font-bold rounded-xl shadow-xs">
                  {(saving || isPending) ? (
                    <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="mr-2 h-3.5 w-3.5" />
                  )}
                  Simpan Perubahan
                </Button>
              </CardFooter>
            </Card>
          </form>
        </div>
      </div>
    </div>
  )
}
